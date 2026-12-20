import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { writeFile } from 'node:fs/promises'

const { INVENTORY_E2E_URL, INVENTORY_E2E_EMAIL, INVENTORY_E2E_PASSWORD, UI_PLAYWRIGHT_MODULE } = process.env
assert.ok(INVENTORY_E2E_URL && INVENTORY_E2E_EMAIL && INVENTORY_E2E_PASSWORD,
  'Set a loopback test server URL and test account credentials.')
const base = new URL(INVENTORY_E2E_URL)
assert.equal(base.hostname, '127.0.0.1', 'This test creates data and requires a disposable loopback environment.')
const { chromium } = await import(UI_PLAYWRIGHT_MODULE ? pathToFileURL(UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const suffix = randomUUID().slice(0, 8).toUpperCase()
const productName = 'Giống lúa E2E ' + suffix
const supplierName = 'Nhà cung cấp E2E ' + suffix

try {
  const context = await browser.newContext({ baseURL: base.origin, viewport: { width: 1440, height: 1000 } })
  let token
  async function api(path, method = 'GET', data) {
    const response = await context.request.fetch(path, {
      method, data, headers: token ? { Authorization: 'Bearer ' + token } : {}, maxRedirects: 0,
    })
    if (!response.ok()) throw new Error(method + ' ' + path + ' → ' + response.status() + ' ' + await response.text())
    return response.status() === 204 ? null : response.json()
  }
  const catalogEmail = process.env.INVENTORY_E2E_CATALOG_EMAIL || INVENTORY_E2E_EMAIL
  const catalogPassword = process.env.INVENTORY_E2E_CATALOG_PASSWORD || INVENTORY_E2E_PASSWORD
  token = (await api('/api/auth/login', 'POST', { identifier: catalogEmail, password: catalogPassword })).accessToken

  const unit = (await api('/api/units?pageSize=100')).items.find(item => item.code === 'BOTTLE')
  assert.ok(unit, 'Run the reference data seed before the test.')
  const category = await api('/api/categories', 'POST', { code: 'QA-' + suffix, name: 'Danh mục E2E ' + suffix })
  const catalog = await api('/api/products', 'POST', {
    categoryId: category.id, sku: 'QA-' + suffix, name: productName,
    packagings: [{ unitId: unit.id, conversionToBase: 1, isBaseUnit: true, isPurchaseUnit: true, isSaleUnit: true }],
  })
  const product = await api('/api/store-products', 'POST', { productId: catalog.id })
  await api('/api/store-products/' + product.id + '/mark-sellable', 'POST')
  const supplier = await api('/api/suppliers', 'POST', { code: 'NCC-' + suffix, name: supplierName })
  await api('/api/store-products/' + product.id, 'PUT', {
    minStockLevelBase: 20,
    replenishment: { enabled: true, targetStockLevelBase: 30, leadTimeDays: 7, safetyStockBase: 0,
      targetCoverageDays: 7, method: 'MIN_MAX', preferredSupplierId: supplier.id },
  })

  // Reference catalogue setup may require Admin, while committing this operational
  // plan requires the Store Owner. Keep both real permission boundaries intact.
  token = (await api('/api/auth/login', 'POST', { identifier: INVENTORY_E2E_EMAIL, password: INVENTORY_E2E_PASSWORD })).accessToken
  assert.equal((await api('/api/auth/me')).role, 'STORE_OWNER', 'Run the receiving workflow as Store Owner')
  await context.addInitScript(value => localStorage.setItem('agrisage_token', value), token)
  const page = await context.newPage()
  page.setDefaultTimeout(40_000)
  await page.goto('/agent/inventory/replenishment')
  await page.getByRole('row', { name: new RegExp(productName) }).getByRole('button', { name: /Thao tác kế hoạch/ }).click()
  await page.getByRole('menuitem', { name: 'Lập kế hoạch nhập', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByRole('button', { name: 'Tạo 1 kế hoạch', exact: true }).click()
  await modal.getByRole('button', { name: 'Chỉnh sửa', exact: true }).click()
  await modal.getByRole('spinbutton', { name: /Số lượng đặt/ }).fill('12')
  await modal.getByRole('spinbutton', { name: /Giá nhập dự kiến/ }).fill('1000')
  await modal.getByRole('button', { name: 'Lưu và duyệt', exact: true }).click()
  await modal.getByRole('button', { name: 'Xác nhận đã đặt hàng' }).click()
  await modal.getByRole('button', { name: 'Lập phiếu nhận' }).waitFor()
  const planId = new URL(page.url()).searchParams.get('plan')
  assert.ok(planId)
  const suggestionPath = '/api/inventory/replenishment/suggestions?storeProductId=' + product.id
  const ordered = (await api(suggestionPath)).items[0]
  assert.equal(ordered.pendingBaseQuantity, 12)
  assert.equal(ordered.suggestedBaseQuantity, 18)

  await modal.getByRole('button', { name: 'Lập phiếu nhận' }).click()
  const createDialog = page.getByRole('dialog', { name: 'Tạo phiếu nhập hàng' })
  await createDialog.getByLabel('Số hóa đơn của nhà cung cấp').fill('HD-' + suffix)
  await createDialog.getByLabel('Mã chứng từ giao hàng').fill('DO-01')
  await createDialog.getByRole('button', { name: 'Tạo phiếu nhập' }).click()
  await page.waitForURL('**/receipts/*')
  const receiptId = new URL(page.url()).pathname.split('/').at(-1)
  const expiryDate = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  const line = {
    storeProductId: product.id, productPackagingId: catalog.packagings[0].id, receivedQuantity: 5,
    purchaseUnitCost: 1000, supplierLotNumber: 'LOT-' + suffix, expiryDate,
  }
  const first = await api('/api/goods-receipts/' + receiptId + '/items', 'POST', line)
  assert.equal(first.purchasePlanId, planId)
  await page.reload()
  await page.getByRole('button', { name: 'Xác nhận nhập hàng', exact: true }).click()
  await page.getByText('Đã xác nhận và ghi kho', { exact: true }).waitFor()
  const partial = await api('/api/inventory/purchase-plans/' + planId)
  assert.equal(partial.status, 'PARTIALLY_RECEIVED')
  assert.equal(partial.lines[0].receivedBaseQuantity, 5)
  const afterFirst = (await api(suggestionPath)).items[0]
  assert.equal(afterFirst.sellableBaseQuantity, 5)
  assert.equal(afterFirst.pendingBaseQuantity, 7)
  assert.equal(afterFirst.suggestedBaseQuantity, 18)

  const second = await api('/api/goods-receipts', 'POST', {
    supplierId: supplier.id, purchasePlanId: planId, supplierInvoiceNumber: 'HD-' + suffix, supplierDeliveryReference: 'DO-02',
    operationKey: randomUUID(), items: [{ ...line, receivedQuantity: 7 }],
  })
  assert.equal((await api('/api/goods-receipts/' + second.id + '/submit', 'POST')).status, 'CONFIRMED')
  await page.goto('/agent/inventory/planning?section=purchase-plans&plan=' + planId)
  await page.getByRole('dialog').getByText('Hoàn thành', { exact: true }).waitFor()
  const final = (await api(suggestionPath)).items[0]
  assert.equal(final.sellableBaseQuantity, 12)
  assert.equal(final.pendingBaseQuantity, 0)
  console.log('PASS trình duyệt và API thật · đề xuất → đặt 12 → nhận 5 + 7 → tồn 12, chờ nhập 0')

  await page.goto('/agent/purchases/receipts/' + second.id)
  await page.getByRole('button', { name: 'Đảo phiếu nhập', exact: true }).click()
  await page.getByLabel(/Lý do đảo phiếu/).fill('Phiếu nhận đợt hai ghi sai')
  await page.getByRole('checkbox', { name: /xác nhận đảo toàn bộ phiếu nhập/ }).check()
  await page.getByRole('button', { name: 'Xác nhận đảo phiếu' }).click()
  await page.getByRole('link', { name: /Đảo phiếu · SM-/ }).waitFor()
  const reopened = await api('/api/inventory/purchase-plans/' + planId)
  assert.equal(reopened.status, 'PARTIALLY_RECEIVED')
  assert.equal(reopened.lines[0].receivedBaseQuantity, 5)
  assert.equal((await api(suggestionPath)).items[0].pendingBaseQuantity, 7)

  await page.goto('/agent/purchases/receipts/' + receiptId)
  await page.getByRole('button', { name: 'Trả hàng đã nhập kho', exact: true }).click()
  await page.getByRole('radio', { name: /Yêu cầu giao bù/ }).check()
  await page.getByRole('spinbutton', { name: new RegExp('Số lượng trả lô LOT-' + suffix) }).fill('2')
  await page.getByLabel(/Lý do trả hàng/).selectOption('Lý do khác')
  await page.getByLabel(/Ghi chú chi tiết/).fill('Trả lại hai đơn vị')
  await page.getByRole('button', { name: 'Xác nhận trả hàng' }).click()
  await page.getByText(/Trả để giao bù · SM-/).waitFor()
  const afterCorrections = (await api(suggestionPath)).items[0]
  assert.equal(afterCorrections.sellableBaseQuantity, 3)
  assert.equal(afterCorrections.pendingBaseQuantity, 9)
  console.log('PASS trình duyệt và API thật · đảo 7 và trả 2 → tồn 3, chờ nhập 9')

  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
  const card = await api('/api/inventory/stock-card?storeProductId=' + product.id +
    '&fromDate=' + day + '&toDate=' + day + '&page=2&pageSize=1')
  assert.equal(card.totalCount, 4)
  assert.equal(card.closingBaseQuantity, 3)
  assert.equal(card.lines.length, 1)
  await page.goto('/agent/inventory/stock-card?storeProductId=' + product.id)
  await page.getByText('4 dòng phát sinh', { exact: true }).waitFor()

  const stocktake = await api('/api/stocktakes', 'POST', { storeProductIds: [product.id] })
  const sheetPath = '/api/stocktakes/' + stocktake.id
  const started = await api(sheetPath + '/start', 'POST')
  const lateLotNumber = 'LO-MOI-' + suffix
  const lateReceipt = await api('/api/goods-receipts', 'POST', {
    supplierId: supplier.id, supplierInvoiceNumber: 'HD-MOI-' + suffix, operationKey: randomUUID(),
    items: [{ ...line, receivedQuantity: 1, supplierLotNumber: lateLotNumber }],
  })
  await api('/api/goods-receipts/' + lateReceipt.id + '/submit', 'POST')
  await api('/api/goods-receipts/' + lateReceipt.id + '/confirm', 'POST')
  await api(sheetPath + '/counts', 'PUT', { counts: started.items.map(item => ({
    itemId: item.id, countedQuantity: item.systemQuantitySnapshot,
  })) })
  await assert.rejects(() => api(sheetPath + '/submit', 'POST'), /POST .*\/submit → (409|422)/)
  const withLateLot = await api(sheetPath + '/items', 'POST', { includeMissing: true })
  const lateLot = withLateLot.items.find(item => item.lotNumber === lateLotNumber)
  assert.equal(lateLot?.systemQuantitySnapshot, 1)
  await api(sheetPath + '/counts', 'PUT', { counts: [{ itemId: lateLot.id, countedQuantity: 1 }] })
  await api(sheetPath + '/submit', 'POST')
  await api(sheetPath + '/complete', 'POST')
  await page.goto('/agent/inventory/stocktake/' + stocktake.id)
  await page.getByRole('button', { name: 'Thao tác phiếu ' + stocktake.stocktakeNumber }).click()
  await page.getByRole('menuitem', { name: 'Lịch sử kiểm đếm' }).click()
  const countEvents = page.getByText('Lưu số đếm', { exact: true })
  await countEvents.nth(1).waitFor()
  assert.equal(await countEvents.count(), 2)
  await page.getByText('Phê duyệt', { exact: true }).waitFor()
  console.log('PASS trình duyệt và API thật · đối chiếu thẻ kho, nạp lô nhập sau khi bắt đầu, xem lịch sử kiểm đếm')

  await page.goto('/agent/inventory')
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Xuất Excel tồn kho', exact: true }).click()
  const download = await downloadEvent
  assert.match(download.suggestedFilename(), /\.xlsx$/)
  assert.equal(await download.failure(), null)
  console.log('PASS trình duyệt và API thật · tải Excel tồn kho')

  await page.goto('/agent/purchases/receipts/' + receiptId)
  await page.getByRole('button', { name: 'Trả hàng đã nhập kho', exact: true }).click()
  await page.getByRole('radio', { name: /Hoàn tiền/ }).check()
  await page.getByRole('spinbutton', { name: new RegExp('Số lượng trả lô LOT-' + suffix) }).fill('1')
  await page.getByLabel(/Lý do trả hàng/).selectOption('Lý do khác')
  await page.getByLabel(/Ghi chú chi tiết/).fill('Nhà cung cấp hoàn tiền')
  await page.getByRole('button', { name: 'Xác nhận trả hàng' }).click()
  await page.getByText(/Trả để hoàn tiền · SM-/).waitFor()
  const afterRefund = (await api(suggestionPath)).items[0]
  assert.equal(afterRefund.pendingBaseQuantity, 9)
  assert.equal(afterRefund.sellableBaseQuantity, 3)
  const receiptAfterRefund = await api('/api/goods-receipts/' + receiptId)
  assert.equal(receiptAfterRefund.items[0].baseQuantity, 5)
  assert.equal(receiptAfterRefund.items[0].returnedBaseQuantity, 3)
  console.log('PASS trình duyệt và API thật · hoàn tiền không tạo thêm hàng chờ, lịch sử nhận và trả được giữ')
  if (process.env.INVENTORY_E2E_FIXTURE) await writeFile(process.env.INVENTORY_E2E_FIXTURE,
    JSON.stringify({ productId: product.id, productName, sku: 'QA-' + suffix,
      packagingId: catalog.packagings[0].id, receiptId, planId }))
} finally {
  await browser.close()
}
