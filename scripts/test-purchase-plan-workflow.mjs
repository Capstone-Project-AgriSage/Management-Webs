import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

const playwright = process.env.UI_PLAYWRIGHT_MODULE
const { chromium } = await import(playwright ? pathToFileURL(playwright).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:55184'
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
const permissions = ['INVENTORY.READ', 'REPLENISHMENT.READ', 'GOODS_RECEIPTS.READ', 'GOODS_RECEIPTS.ADD_ITEM', 'GOODS_RECEIPTS.CREATE', 'GOODS_RECEIPTS.UPDATE', 'GOODS_RECEIPTS.CONFIRM', 'GOODS_RECEIPTS.CANCEL', 'GOODS_RECEIPTS.IMPORT', 'GOODS_RECEIPTS.PREVIEW_IMPORT']
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const planRequests = []
const receiptRequests = []
let importChecks = 0
let plan
let receipt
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
    if (path === '/api/suppliers') return json(paged([{ id: 'supplier-1', name: 'Nhà cung cấp thử nghiệm', isActive: true }, { id: 'supplier-2', name: 'Nhà cung cấp khác', isActive: true }]))
    if (path === '/api/inventory/replenishment/suggestions') return json({
      ...paged([{
        storeProductId: 'product-1', sku: 'SKU', productName: 'Giống lúa', baseUnit: 'KG',
        onHandBaseQuantity: 10, sellableBaseQuantity: 10, targetBaseQuantity: 100, suggestedBaseQuantity: 60, suggestedPurchaseQuantity: 6,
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
    if (path === '/api/inventory/purchase-plans/plan-1/submit') {
      assert.equal(role, 'SALES_STAFF')
      plan = { ...plan, status: 'PENDING_APPROVAL' }
      return json(plan)
    }
    if (path === '/api/inventory/purchase-plans/plan-1/commit') {
      assert.equal(role, 'STORE_OWNER')
      assert.equal(plan.status, 'PENDING_APPROVAL')
      plan = { ...plan, status: 'COMMITTED' }
      return json(plan)
    }
    if (path === '/api/inventory/purchase-plans/plan-1/order') {
      assert.equal(plan.status, 'COMMITTED')
      plan = { ...plan, status: 'ORDERED', expectedOn: request.postDataJSON().expectedOn }
      return json(plan)
    }
    if (path === '/api/inventory/purchase-plans/plan-1/order-excel') {
      assert.ok(['COMMITTED', 'ORDERED', 'PARTIALLY_RECEIVED'].includes(plan.status))
      return route.fulfill({ status: 200, headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': 'attachment; filename="Don-dat-hang-KH-20261203-0001.xlsx"',
      }, body: 'mock order workbook' })
    }
    if (path === '/api/inventory/purchase-plans/plan-1/close-short' || path === '/api/inventory/purchase-plans/plan-1/cancel') {
      const reason = request.postDataJSON().reason
      assert.equal(reason, path.endsWith('/cancel') ? 'Nhà cung cấp ngừng giao hàng' : 'Không tiếp tục nhận phần còn thiếu')
      plan = { ...plan, status: path.endsWith('/cancel') ? 'CANCELLED' : 'CLOSED_SHORT', approvalHistory: [{
        action: path.endsWith('/cancel') ? 'PURCHASE_PLAN_CANCELLED' : 'PURCHASE_PLAN_CLOSED_SHORT', occurredAt: today, actorName: 'Chủ cửa hàng', reason,
      }] }
      return json(plan)
    }
    if (path === '/api/goods-receipts/import-template') {
      assert.equal(new URL(request.url()).searchParams.get('purchasePlanId'), 'plan-1')
      return route.fulfill({ status: 200, headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, body: 'mock workbook' })
    }
    if (path === '/api/goods-receipts/import/preview') {
      const body = request.postData()
      const invalid = body.includes('bad.xlsx')
      if (body.includes('review.xlsx')) {
        assert.ok(body.includes('name="purchasePlanId"'))
        assert.ok(body.includes('plan-1'))
      }
      importChecks++
      return json({ header: { supplierId: 'supplier-1', receivedAt: '2026-12-01T09:30:00+07:00', supplierInvoiceNumber: '000123', supplierInvoiceDate: '2026-12-01', supplierDeliveryReference: 'GH-0001', note: 'Ghi chú từ Excel' }, fileName: 'workbook.xlsx', rowCount: 1, validRowCount: invalid ? 0 : 1, subtotalAmount: invalid ? 0 : 24000,
        rows: [{ rowNumber: 6, sku: 'SKU', productName: 'Giống lúa', packaging: 'bao', quantity: 2,
          unitCost: 12000, lotNumber: 'LOT-EXCEL', expiryDate: '2028-12-04', manufactureDate: null, lineTotalAmount: 24000,
          errors: invalid ? [{ column: 'Quantity', message: 'Required.' }] : [],
          approvalReasons: invalid ? [] : ['QUANTITY_OVER_PLAN'] }] })
    }
    if (path === '/api/products/catalog-2') return json({
      id: 'catalog-2', name: 'Phân bón', sku: 'SKU-2', status: 'ACTIVE',
      requiresLotTracking: true, requiresExpiryDate: true,
      packagings: [{ id: 'package-2', unitName: 'gói', unitCode: 'KG', conversionToBase: 10,
        isPurchaseUnit: true, isBaseUnit: true, status: 'ACTIVE' }],
    })
    if (path === '/api/goods-receipts' && request.method() === 'POST') {
      receiptRequests.push(request.postDataJSON())
      receipt = {
        id: 'receipt-1', receiptNumber: 'GR-01', purchasePlanId: request.postDataJSON().purchasePlanId, supplierId: plan.supplierId,
        supplierName: plan.supplierName, status: 'DRAFT', sourceType: 'MANUAL', createdBy: 'owner',
        totalAmount: 12000, subtotalAmount: 12000, receivedAt: today,
        plannedItems: request.postDataJSON().purchasePlanId ? [{ storeProductId: 'product-2', productId: 'catalog-2',
          productPackagingId: 'package-2', productName: 'Phân bón', sku: 'SKU-2', purchaseUnit: 'gói',
          baseUnit: 'KG', remainingBaseQuantity: 30, suggestedPurchaseQuantity: 3, estimatedUnitCost: 4000 }] : [],
        items: [{ id: 'item-1', storeProductId: 'product-1', productName: 'Giống lúa', sku: 'SKU',
          receivedQuantity: 1, baseQuantity: 10, purchaseUnitCost: 12000, baseUnitCost: 1200,
          lineTotalAmount: 12000, conversionToBaseSnapshot: 10 }],
      }
      return json(receipt, 201)
    }
    if (path === '/api/goods-receipts/receipt-1') return json(receipt)
    if (path === '/api/goods-receipts/receipt-1/submit') {
      receipt = { ...receipt, status: 'PENDING_APPROVAL', approvalHistory: [
        { action: 'GOODS_RECEIPT_SUBMITTED', occurredAt: today, actorName: 'Chủ cửa hàng', reason: 'UNPLANNED_PRODUCT' },
      ] }
      return json(receipt)
    }
    if (path === '/api/goods-receipts/receipt-1/confirm') {
      assert.equal(role, 'STORE_OWNER')
      assert.equal(receipt.status, 'PENDING_APPROVAL')
      receipt = { ...receipt, status: 'CONFIRMED', confirmedAt: today, stockMovementId: 'movement-1' }
      plan = { ...plan, receipts: [{ id: receipt.id, receiptNumber: receipt.receiptNumber,
        status: receipt.status, receivedAt: today, confirmedAt: today,
        lines: [{ storeProductId: 'product-1', baseQuantity: 10 }] }] }
      return json(receipt)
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
  await modal.getByRole('heading', { name: 'Xác nhận lập kế hoạch nhập hàng', exact: true }).waitFor()
  assert.equal(await modal.getByText('84.000 đ', { exact: true }).count(), 1)
  await modal.getByLabel('Ghi chú chung').fill('Giao thành hai đợt')
  assert.equal(await modal.getByRole('button', { name: 'Duyệt kế hoạch', exact: true }).count(), 0)
  await modal.getByRole('button', { name: 'Tạo 1 kế hoạch', exact: true }).click()
  await modal.getByRole('alert').waitFor()
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await modal.getByText('Tiến độ nhận hàng').waitFor()
  assert.equal(await modal.getByRole('button', { name: 'Duyệt kế hoạch', exact: true }).count(), 0)
  assert.equal(await modal.getByRole('button', { name: 'Tải đơn đặt hàng', exact: true }).count(), 0)
  await modal.getByRole('button', { name: 'Gửi duyệt', exact: true }).click()
  await modal.getByText('Chờ duyệt', { exact: true }).waitFor()
  role = 'STORE_OWNER'
  await page.reload()
  await modal.getByRole('button', { name: 'Duyệt kế hoạch', exact: true }).click()
  const downloaded = page.waitForEvent('download')
  await modal.getByRole('button', { name: 'Tải đơn đặt hàng', exact: true }).click()
  assert.equal((await downloaded).suggestedFilename(), 'Don-dat-hang-KH-20261203-0001.xlsx')
  await modal.getByRole('button', { name: 'Xác nhận đã đặt hàng' }).click()
  assert.equal(planRequests.length, 2)
  assert.equal(planRequests[0].operationKey, planRequests[1].operationKey)
  assert.equal(planRequests[0].lines[0].purchaseQuantity, 6)
  assert.equal(planRequests[0].lines.length, 2)
  assert.equal(planRequests[0].lines[1].estimatedUnitCost, 4000)
  assert.equal(planRequests[0].note, 'Giao thành hai đợt')
  await modal.getByRole('button', { name: 'Lập phiếu nhận' }).waitFor()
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
  await modal.getByText('Tiến độ nhận hàng').waitFor()
  await modal.getByRole('button', { name: 'Đóng' }).click()
  await planActions.click()
  await page.getByRole('menuitem', { name: 'Tạo phiếu nhập', exact: true }).click()
  const createDialog = page.getByRole('dialog', { name: 'Tạo phiếu nhập hàng' })
  assert.equal(await createDialog.getByRole('radio', { name: /Nhập đột xuất/ }).count(), 0)
  assert.equal(await createDialog.getByLabel('Nhà cung cấp', { exact: false }).first().inputValue(), 'Nhà cung cấp thử nghiệm')
  await createDialog.getByLabel('Số hóa đơn của nhà cung cấp').fill('HD-01')
  await createDialog.getByLabel('Mã chứng từ giao hàng').fill('ĐỢT-02')
  await createDialog.getByRole('button', { name: 'Tạo phiếu nhập' }).click()
  await page.waitForURL('**/receipts/receipt-1')
  assert.equal(receiptRequests.length, 1)
  assert.equal(receiptRequests[0].purchasePlanId, 'plan-1')
  assert.equal(receiptRequests[0].supplierDeliveryReference, 'ĐỢT-02')
  assert.match(receiptRequests[0].operationKey, /^[a-f0-9-]{36}$/)
  await page.getByText('Chưa nhập thực nhận', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Nhập thực nhận Phân bón' }).click()
  const lineDialog = page.getByRole('dialog')
  assert.equal(await lineDialog.getByLabel('Số lượng nhận *', { exact: true }).inputValue(), '3')
  assert.equal(await lineDialog.getByLabel('Đơn giá nhập mỗi quy cách (đ) *', { exact: true }).inputValue(), '4000')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Xác nhận nhập hàng', exact: true }).click()
  await page.getByText('Có sản phẩm ngoài kế hoạch', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Phê duyệt', exact: true }).click()
  await page.getByRole('dialog', { name: 'Thông tin và thao tác' }).getByRole('button', { name: 'Phê duyệt', exact: true }).click()
  await page.getByText('Đã nhập kho thành công', { exact: true }).waitFor()
  await page.goto(base + '/agent/inventory/planning?section=purchase-plans&plan=plan-1')
  await page.getByText('Lần 1 · Phiếu nhập GR-01', { exact: true }).waitFor()
  await page.getByText(/^Đã nhập/).filter({ hasText: /1 bao[\s\S]*6 bao/ }).waitFor()
  await page.getByRole('link', { name: 'Xem phiếu nhập GR-01' }).click()
  await page.waitForURL('**/receipts/receipt-1')
  await page.goto(base + '/agent/purchases/receipts')
  await page.getByRole('button', { name: 'Tạo phiếu nhập', exact: true }).click()
  await createDialog.getByRole('combobox', { name: /Kế hoạch nhập hàng/ }).click()
  await page.getByRole('listbox', { name: /Kế hoạch nhập hàng/ }).getByRole('option', { name: /KH-20261203-0001/ }).click()
  await createDialog.getByText('Sản phẩm còn chờ nhận').waitFor()
  assert.equal(await createDialog.locator('#gr-supplier').inputValue(), 'Nhà cung cấp thử nghiệm')
  await createDialog.getByLabel('Ngày nhận hàng').waitFor()
  await createDialog.getByLabel('Giờ nhận hàng').waitFor()
  assert.equal(await createDialog.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1), true)
  await createDialog.getByRole('radio', { name: /Nhập đột xuất/ }).check()
  assert.equal(await createDialog.getByRole('combobox', { name: /Kế hoạch nhập hàng/ }).count(), 0)
  await createDialog.getByRole('combobox', { name: /Nhà cung cấp/ }).click()
  await page.getByRole('listbox', { name: /Nhà cung cấp/ }).getByRole('option', { name: 'Nhà cung cấp thử nghiệm', exact: true }).click()
  await createDialog.getByRole('button', { name: 'Tạo phiếu nhập', exact: true }).click()
  await page.waitForURL('**/receipts/receipt-1')
  assert.equal(receiptRequests[1].purchasePlanId, undefined)
  assert.equal(receiptRequests[1].supplierId, 'supplier-1')
  await page.goto(base + '/agent/purchases/receipts/import?plan=plan-1&supplier=untrusted')
  await page.getByRole('button', { name: 'Tải mẫu theo kế hoạch' }).waitFor()
  const workbook = { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('mock workbook') }
  await page.getByRole('button', { name: 'Tải mẫu theo kế hoạch' }).click()
  await page.locator('#im-file').setInputFiles({ ...workbook, name: 'review.xlsx' })
  await page.getByText('Vượt số lượng còn lại', { exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Thông tin phiếu nhập', exact: true }).waitFor()
  await page.getByText('Ghi chú từ Excel', { exact: true }).waitFor()
  await page.getByText('GH-0001', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^Tạo phiếu (và gửi duyệt|nhập hàng)$/ }).isEnabled(), true)
  await page.goto(base + '/agent/purchases/receipts/import')
  await page.locator('#im-file').setInputFiles({ ...workbook, name: 'bad.xlsx' })
  await page.getByText('Lỗi dữ liệu · Dòng Excel 6', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button', { name: /^Tạo phiếu (và gửi duyệt|nhập hàng)$/ }).isEnabled(), false)
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  assert.equal(await page.getByText('Xem trước dữ liệu nhập hàng', { exact: true }).count(), 0)
  await page.locator('#im-file').setInputFiles({ ...workbook, name: 'bad.xlsx' })
  await page.getByText('Lỗi dữ liệu · Dòng Excel 6', { exact: true }).waitFor()
  assert.equal(importChecks, 3)
  await mkdir('../outputs/purchase-plan-ui-review', { recursive: true })
  await page.goto(base + '/agent/inventory/planning?section=purchase-plans&plan=plan-1')
  await modal.getByRole('button', { name: 'Tải đơn đặt hàng', exact: true }).waitFor()
  assert.equal(await modal.locator('.modal-footer').getByRole('button', { name: 'Tải đơn đặt hàng' }).count(), 0)
  await modal.getByRole('button', { name: 'Sửa ngày dự kiến nhận' }).click()
  await modal.getByLabel('Ngày dự kiến nhận', { exact: true }).waitFor()
  await modal.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await modal.getByRole('button', { name: 'Thao tác khác', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Kết thúc thiếu hàng', exact: true }).waitFor()
  await page.screenshot({ path: '../outputs/purchase-plan-ui-review/detail-desktop.png' })
  await page.getByRole('menuitem', { name: 'Kết thúc thiếu hàng', exact: true }).click()
  const closeDialog = page.getByRole('dialog', { name: 'Kết thúc thiếu hàng', exact: true })
  assert.equal(await closeDialog.getByRole('button', { name: 'Xác nhận kết thúc', exact: true }).isEnabled(), false)
  await closeDialog.getByLabel('Lý do kết thúc', { exact: false }).fill('   ')
  assert.equal(await closeDialog.getByRole('button', { name: 'Xác nhận kết thúc', exact: true }).isEnabled(), false)
  await closeDialog.getByLabel('Lý do kết thúc', { exact: false }).fill('Không tiếp tục nhận phần còn thiếu')
  await page.screenshot({ path: '../outputs/purchase-plan-ui-review/close-short-desktop.png' })
  await closeDialog.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await modal.getByRole('button', { name: 'Thao tác khác', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Kết thúc thiếu hàng', exact: true }).click()
  await closeDialog.getByLabel('Lý do kết thúc', { exact: false }).fill('Không tiếp tục nhận phần còn thiếu')
  await closeDialog.getByRole('button', { name: 'Xác nhận kết thúc', exact: true }).click()
  await modal.getByText('Không tiếp tục nhận phần còn thiếu', { exact: true }).waitFor()
  assert.equal(await modal.getByRole('button', { name: 'Thao tác khác', exact: true }).count(), 0)
  plan = { ...plan, status: 'ORDERED', approvalHistory: [] }
  await page.reload()
  await modal.getByRole('button', { name: 'Thao tác khác', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Hủy kế hoạch', exact: true }).click()
  const cancelDialog = page.getByRole('dialog', { name: 'Hủy kế hoạch nhập hàng', exact: true })
  assert.equal(await cancelDialog.getByRole('button', { name: 'Xác nhận hủy', exact: true }).isEnabled(), false)
  await cancelDialog.getByLabel('Lý do hủy', { exact: false }).fill('Nhà cung cấp ngừng giao hàng')
  await page.screenshot({ path: '../outputs/purchase-plan-ui-review/cancel-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await cancelDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  await page.screenshot({ path: '../outputs/purchase-plan-ui-review/cancel-mobile.png' })
  await cancelDialog.getByRole('button', { name: 'Xác nhận hủy', exact: true }).click()
  await modal.getByText('Nhà cung cấp ngừng giao hàng', { exact: true }).waitFor()
  await modal.getByText('Đã hủy', { exact: true }).waitFor()
  assert.equal(await modal.getByRole('button', { name: 'Tải đơn đặt hàng', exact: true }).count(), 0)
  assert.deepEqual(errors, [])
  console.log('PASS chọn nhiều dòng, nhân viên lưu nháp, gửi lại cùng khóa, nhân viên gửi duyệt, chủ cửa hàng duyệt/đặt và duyệt phiếu nhận ngoại lệ')
} finally {
  await browser.close()
}
