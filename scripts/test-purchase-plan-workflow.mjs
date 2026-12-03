import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const playwright = process.env.UI_PLAYWRIGHT_MODULE
const { chromium } = await import(playwright ? pathToFileURL(playwright).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:55184'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const permissions = ['INVENTORY.READ', 'REPLENISHMENT.READ', 'GOODS_RECEIPTS.READ', 'GOODS_RECEIPTS.CREATE', 'GOODS_RECEIPTS.CONFIRM']
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const planRequests = []
const receiptRequests = []
let plan
let role = 'SALES_STAFF'
try {
  const context = await browser.newContext({ viewport: { width: Number(process.env.UI_TEST_WIDTH ?? 1440), height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'purchase-plan-test'))
  await context.route('**/api/**', async route => {
    const request = route.request()
    const { pathname: path } = new URL(request.url())
    if (!path.startsWith('/api/')) return route.continue()
    const json = (value, status = 200) => route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(value),
    }).catch(() => {})
    if (path === '/api/realtime/negotiate') return route.abort()
    if (path === '/api/auth/me') return json({ id: role === 'STORE_OWNER' ? 'owner' : 'staff', fullName: 'Người thử nghiệm', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions })
    if (path === '/api/suppliers') return json(paged([{ id: 'supplier-1', name: 'Nhà cung cấp thử nghiệm' }]))
    if (path === '/api/inventory/replenishment/suggestions') return json({
      ...paged([{
        storeProductId: 'product-1', sku: 'SKU', productName: 'Giống lúa', baseUnit: 'KG',
        onHandBaseQuantity: 10, sellableBaseQuantity: 10, targetBaseQuantity: 100, suggestedBaseQuantity: 50, suggestedPurchaseQuantity: 5,
        purchasePackagingId: 'package-1', purchaseUnit: 'bao', priority: 'MEDIUM', reasonCodes: ['LOW_STOCK'],
        dataStatus: 'SUFFICIENT', daysOfStock: null, estimatedStockoutDate: null, leadTimeDays: 7,
        pendingBaseQuantity: 40, incomingInTimeBaseQuantity: 40, preferredSupplierId: 'supplier-1', estimatedPurchaseUnitCost: 12000,
      }, {
        storeProductId: 'product-2', sku: 'SKU2', productName: 'Phân bón', baseUnit: 'KG', onHandBaseQuantity: 15,
        sellableBaseQuantity: 15, targetBaseQuantity: 30, suggestedBaseQuantity: 15, suggestedPurchaseQuantity: 3,
        purchasePackagingId: 'package-2', purchaseUnit: 'gói', priority: 'MEDIUM', reasonCodes: ['LOW_STOCK'],
        dataStatus: 'SUFFICIENT', leadTimeDays: 7, preferredSupplierId: 'supplier-1', estimatedPurchaseUnitCost: 4000,
      }]),
      generatedAt: new Date().toISOString(), fromDate: today, toDate: today,
    })
    if (path === '/api/inventory/purchase-plans') {
      if (request.method() === 'GET') return json({ ...paged(plan ? [plan] : []),
        summary: { draft: plan?.status === 'DRAFT' ? 1 : 0, committed: plan?.status === 'COMMITTED' ? 1 : 0,
          awaitingReceipt: plan?.status === 'ORDERED' ? 1 : 0, completed: 0,
          remainingEstimatedTotal: plan?.status === 'ORDERED' ? plan.estimatedTotal : 0, draftsMissingUnitCost: 0 } })
      const body = request.postDataJSON()
      planRequests.push(body)
      plan ??= {
        id: 'plan-1', supplierId: body.supplierId, supplierName: 'Nhà cung cấp thử nghiệm',
        status: 'DRAFT', expectedOn: body.expectedOn, planNumber: 'KH-20261203-0001', createdBy: 'staff', createdByName: 'Nhân viên thử nghiệm',
        createdAt: today, note: body.note, itemCount: body.lines.length, progressPercent: 0, receipts: [],
        estimatedTotal: body.lines.reduce((sum, line) => sum + line.purchaseQuantity * line.estimatedUnitCost, 0),
        lines: body.lines.map(line => ({
          ...line, productName: line.storeProductId === 'product-1' ? 'Giống lúa' : 'Phân bón', conversionToBase: 10,
          purchaseUnit: line.storeProductId === 'product-1' ? 'bao' : 'gói', baseUnit: 'KG',
          orderedBaseQuantity: line.purchaseQuantity * 10, receivedBaseQuantity: 0, remainingBaseQuantity: line.purchaseQuantity * 10,
        })),
      }
      if (planRequests.length === 1) return route.abort()
      return json(plan, 201)
    }
    if (path === '/api/inventory/purchase-plans/plan-1') return json(plan)
    if (path === '/api/inventory/purchase-plans/plan-1/commit') {
      assert.equal(role, 'STORE_OWNER')
      plan = { ...plan, status: 'COMMITTED' }
      return json(plan)
    }
    if (path === '/api/inventory/purchase-plans/plan-1/order') {
      assert.equal(plan.status, 'COMMITTED')
      plan = { ...plan, status: 'ORDERED', expectedOn: request.postDataJSON().expectedOn }
      return json(plan)
    }
    if (path === '/api/goods-receipts' && request.method() === 'POST') {
      receiptRequests.push(request.postDataJSON())
      return json({ id: 'receipt-1', receiptNumber: 'GR-01' }, 201)
    }
    return json(path.endsWith('/unread-count') ? { count: 0 } : paged([]))
  })

  const page = await context.newPage()
  page.setDefaultTimeout(45_000)
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const failedRequests = []
  page.on('requestfailed', request => failedRequests.push({ url: request.url(), error: request.failure()?.errorText }))
  page.on('response', response => {
    if (response.status() >= 400) failedRequests.push({ url: response.url(), status: response.status() })
  })
  await page.goto(base + '/agent/inventory/replenishment')
  try {
    await page.getByRole('checkbox', { name: 'Chọn tất cả sản phẩm trên trang' }).check()
  } catch (error) {
    console.error(page.url(), await page.locator('body').innerText(), errors, failedRequests)
    throw error
  }
  await page.getByText('Đã chọn 2 sản phẩm').waitFor()
  await page.getByRole('button', { name: 'Lập kế hoạch nhập', exact: true }).click()
  const modal = page.getByRole('dialog')
  await modal.getByLabel('Số lượng đặt (bao)').fill('6')
  assert.equal(await modal.getByText('84.000 đ', { exact: true }).count(), 1)
  await modal.getByLabel('Ghi chú kế hoạch').fill('Giao thành hai đợt')
  assert.equal(await modal.getByRole('button', { name: 'Chốt kế hoạch', exact: true }).count(), 0)
  await modal.getByRole('button', { name: 'Lưu nháp' }).click()
  await modal.getByRole('alert').waitFor()
  await modal.getByRole('button', { name: 'Lưu nháp' }).click()
  await modal.getByText('Tiến độ theo sản phẩm').waitFor()
  assert.equal(await modal.getByRole('button', { name: 'Chốt kế hoạch', exact: true }).count(), 0)
  role = 'STORE_OWNER'
  await page.reload()
  await modal.getByRole('button', { name: 'Chốt kế hoạch', exact: true }).click()
  await modal.getByRole('button', { name: 'Xác nhận đã đặt hàng' }).click()
  assert.equal(planRequests.length, 2)
  assert.equal(planRequests[0].operationKey, planRequests[1].operationKey)
  assert.equal(planRequests[0].lines[0].purchaseQuantity, 6)
  assert.equal(planRequests[0].lines.length, 2)
  assert.equal(planRequests[0].lines[1].estimatedUnitCost, 4000)
  assert.equal(planRequests[0].note, 'Giao thành hai đợt')
  await modal.getByRole('button', { name: 'Lập phiếu nhận đợt này' }).waitFor()
  await modal.getByRole('button', { name: 'Đóng' }).click()
  const summary = page.getByLabel('Tổng hợp kế hoạch nhập')
  await summary.getByText('Chi phí nhập dự kiến còn lại đã có đơn giá').waitFor()
  await summary.getByText('84.000 đ', { exact: true }).waitFor()
  await page.getByText('1 kế hoạch', { exact: true }).waitFor()
  const table = page.getByRole('table', { name: 'Danh sách kế hoạch nhập' })
  await table.getByRole('columnheader', { name: 'Mã KH / Nhà cung cấp' }).waitFor()
  const planRow = table.getByRole('row', { name: /KH-20261203-0001/ })
  await planRow.getByText('Nhà cung cấp thử nghiệm', { exact: true }).waitFor()
  await planRow.getByRole('cell', { name: '84.000 đ', exact: true }).waitFor()
  await planRow.getByText('Chờ nhận hàng', { exact: true }).waitFor()
  const planActions = planRow.getByRole('button', { name: 'Thao tác kế hoạch KH-20261203-0001' })
  await planActions.click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
  await modal.getByText('Tiến độ theo sản phẩm').waitFor()
  await modal.getByRole('button', { name: 'Đóng' }).click()
  await planActions.click()
  await page.getByRole('menuitem', { name: 'Tạo phiếu nhập', exact: true }).click()
  await modal.getByLabel('Số hóa đơn của nhà cung cấp').fill('HD-01')
  await modal.getByLabel('Mã chứng từ giao hàng').fill('ĐỢT-02')
  await modal.getByRole('button', { name: 'Tạo phiếu nháp' }).click()
  await page.waitForURL('**/receipts/receipt-1')
  assert.equal(receiptRequests.length, 1)
  assert.equal(receiptRequests[0].purchasePlanId, 'plan-1')
  assert.equal(receiptRequests[0].supplierDeliveryReference, 'ĐỢT-02')
  assert.match(receiptRequests[0].operationKey, /^[a-f0-9-]{36}$/)
  assert.deepEqual(errors, [])
  console.log('PASS chọn nhiều dòng, nhân viên lưu nháp, gửi lại cùng khóa, chủ cửa hàng chốt/đặt và lập phiếu nhận liên kết')
} finally {
  await browser.close()
}
