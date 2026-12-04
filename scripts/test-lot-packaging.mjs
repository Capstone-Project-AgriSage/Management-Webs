import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const output = process.env.UI_SCREENSHOT_DIR
if (output) await mkdir(output, { recursive: true })
try {
 for (const mobile of [false, true]) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'packaging-test'))
  let confirmed = false, whole = null, loose = null, version = 7, conflict = false
  const writes = []
  const packing = () => ({ confirmed, packagingId: 'bag', unitCode: 'BAG', baseUnit: 'KG', conversionToBase: 50,
   wholePackageCount: whole, looseBaseQuantity: loose, availableWholePackageCount: whole, availableLooseBaseQuantity: loose,
   wholeReservedBaseQuantity: 0, looseReservedBaseQuantity: 0, version, costPerPackage: 15.5, costPerBaseUnit: .31 })
  const lot = () => ({ id: 'lot', storeProductId: 'sp', productId: 'product', sku: 'PACK', productName: 'NPK đóng gói',
   lotNumber: 'SKU-1703', status: 'ACTIVE', expiryDate: '2028-01-27', isExpired: false, quantityOnHand: 1000,
   quantityReserved: 0, quantityAvailable: 1000, sellableQuantity: confirmed ? 1000 : 0, averageUnitCost: .31, totalCostValue: 310, packaging: packing() })
  const stock = () => ({ storeProductId: 'sp', productName: 'NPK đóng gói', sku: 'PACK', baseUnit: 'KG',
   displayPackaging: { unitCode: 'BAG', conversionToBase: 50 }, onHandBaseQuantity: 1000, reservedBaseQuantity: 0,
   availableBaseQuantity: 1000, sellableAvailableBaseQuantity: confirmed ? 1000 : 0, minStockLevelBase: 100,
   isLowStock: !confirmed, stockValue: 310, lotCount: 1, nearestExpiryDate: '2028-01-27',
   packaging: { ...packing(), unverifiedBaseQuantity: confirmed ? 0 : 1000 } })
  await context.route('**/api/**', async route => {
   const req = route.request(), path = new URL(req.url()).pathname
   if (!path.startsWith('/api/')) return route.continue()
   const json = data => route.fulfill({ json: data })
   if (path.includes('/realtime/')) return route.abort()
   if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Owner', role: 'STORE_OWNER', status: 'ACTIVE' })
   if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: ['INVENTORY.READ', 'INVENTORY.CONFIRM_PACKAGING', 'INVENTORY.OPEN_PACKAGES'] })
   if (path.endsWith('/unread-count')) return json({ count: 0 })
   if (path === '/api/catalog/categories') return json([])
   if (path === '/api/inventory/stock-summary') return json(paged([stock()]))
   if (path === '/api/inventory/lots') return json(paged([lot()]))
   if (req.method() === 'POST' && path.includes('/packaging/')) {
    const body = req.postDataJSON(); writes.push({ path, body })
    if (conflict) return route.fulfill({ status: 409, json: { title: 'Tồn vừa thay đổi', detail: 'Hãy tải lại lô' } })
    assert.equal(body.expectedVersion, version)
    assert.ok(body.operationKey && body.reason)
    if (path.endsWith('/confirm')) { assert.equal(body.packagingId, 'bag'); whole = body.wholePackageCount; loose = body.looseBaseQuantity; confirmed = true }
    else { whole -= body.packageCount; loose += body.packageCount * 50 }
    assert.equal(whole * 50 + loose, 1000); version++
    return json(lot())
   }
   return json(paged([]))
  })
  const page = await context.newPage()
  page.on('pageerror', e => { throw e })
  await page.goto((process.env.UI_TEST_URL || 'http://127.0.0.1:5175') + '/agent/inventory')
  await page.getByRole('button', { name: 'Thao tác tồn kho NPK đóng gói' }).click()
  await page.getByText('Xem chi tiết', { exact: true }).click()
  await page.getByRole('button', { name: 'Thao tác lô SKU-1703' }).waitFor()
  assert.match(await page.getByRole('dialog').innerText(), /15,5 đ\/bao/)
  assert.match(await page.getByRole('dialog').innerText(), /0,31 đ\/kg/)
  await page.getByRole('button', { name: 'Thao tác lô SKU-1703' }).click()
  await page.getByText('Xác nhận đóng gói thực tế', { exact: true }).click()
  let dialog = page.getByRole('dialog').last()
  await dialog.getByRole('heading', { name: 'Xác nhận đóng gói thực tế' }).waitFor()
  assert.equal(await dialog.getByLabel('Số bao nguyên (bao)').inputValue(), '')
  assert.equal(await dialog.getByLabel('Hàng lẻ (kg)').inputValue(), '')
  await dialog.getByLabel('Số bao nguyên (bao)').fill('19')
  await dialog.getByLabel('Hàng lẻ (kg)').fill('100')
  await dialog.getByLabel('Lý do xác nhận').fill('Đếm thực tế tại kho')
  assert.equal(await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).isEnabled(), false)
  await dialog.getByLabel('Số bao nguyên (bao)').fill('18')
  if (output) await dialog.screenshot({ path: `${output}/packaging-confirm-${mobile ? 'mobile' : 'desktop'}.png` })
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click()
  await page.getByRole('dialog').last().getByRole('heading', { name: 'Xác nhận đóng gói thực tế' }).waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Thao tác lô SKU-1703' }).click()
  await page.getByText('Mở bao nguyên', { exact: true }).click()
  dialog = page.getByRole('dialog').last()
  await dialog.getByLabel('Số bao cần mở').fill('1')
  await dialog.getByLabel('Lý do xác nhận').fill('Xác nhận mở để bán kg')
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click()
  await page.getByRole('heading', { name: 'Xác nhận mở bao' }).waitFor({ state: 'detached' })
  assert.equal(whole, 17); assert.equal(loose, 150); assert.equal(writes.length, 2)
  await page.getByRole('dialog').getByText('17 bao + 150 kg lẻ', { exact: true }).first().waitFor()
  if (output) await page.getByRole('dialog').screenshot({ path: `${output}/packaging-detail-${mobile ? 'mobile' : 'desktop'}.png` })
  conflict = true
  await page.getByRole('button', { name: 'Thao tác lô SKU-1703' }).click()
  await page.getByText('Mở bao nguyên', { exact: true }).click()
  dialog = page.getByRole('dialog').last()
  await dialog.getByLabel('Số bao cần mở').fill('1'); await dialog.getByLabel('Lý do xác nhận').fill('Kiểm tra xung đột')
  await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).click()
  await dialog.getByRole('alert').waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Xác nhận', exact: true }).isEnabled(), false)
  assert.equal(whole, 17); assert.equal(loose, 150)
  console.log(`PASS ${mobile ? 'mobile' : 'desktop'}: unknown counts blank; exact classification; explicit opening; precise costs; stale version blocked`)
  await context.close()
 }
} finally { await browser.close() }
