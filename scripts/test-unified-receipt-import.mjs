import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:55185'
const header = { supplierId: 'supplier-1', purchasePlanId: 'plan-1', receivedAt: '2026-12-01T09:30:00+07:00',
  supplierInvoiceNumber: '000123', supplierInvoiceDate: '2026-12-01', supplierDeliveryReference: '000456', note: 'Giao theo kế hoạch' }
let previews = 0
let imports = 0
let approvalScenario = false
let submitFails = false
let submissions = 0
let maySubmit = true
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'unified-import-test'))
  await context.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (path.includes('/realtime/')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'staff', fullName: 'Nhân viên', role: 'SALES_STAFF', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions: ['REPLENISHMENT.READ', 'GOODS_RECEIPTS.READ', 'GOODS_RECEIPTS.CREATE', 'GOODS_RECEIPTS.IMPORT', 'GOODS_RECEIPTS.PREVIEW_IMPORT', ...(maySubmit ? ['GOODS_RECEIPTS.UPDATE'] : [])] })
    if (path === '/api/goods-receipts/import/preview') {
      previews++
      assert.ok(!request.postData().includes('name="supplierId"'), 'Upload should not require manual supplier selection')
      assert.ok(!request.postData().includes('name="receivedAt"'), 'Receipt date must come from Excel')
      if (request.postData().includes('server-error.xlsx')) return json({ detail: 'An unexpected error occurred.', traceId: 'excel-trace-test' }, 500)
      if (request.postData().includes('empty.xlsx')) return json({ errors: { file: ['File chưa có hàng nhập. Điền tại trang Nhập hàng từ dòng 6 rồi lưu lại.'] } }, 400)
      if (request.postData().includes('missing-supplier.xlsx')) return json({ errors: { file: ['Không xác định được nhà cung cấp trong file.'] } }, 400)
      const invalid = request.postData().includes('bad.xlsx')
      return json({ header: approvalScenario ? { ...header, purchasePlanId: undefined } : header, supplierName: 'Nhà cung cấp thử nghiệm', planNumber: approvalScenario ? null : 'KH-20261201-0001',
        rowCount: 1, validRowCount: invalid ? 0 : 1, subtotalAmount: 2474040,
        rows: [{ rowNumber: 6, sku: '00001', productName: 'Phân hữu cơ', packaging: 'Bao 20 kg', quantity: 24,
          unitCost: 103085, lotNumber: '00001', expiryDate: '2028-12-01', lineTotalAmount: 2474040,
          errors: invalid ? [{ column: 'Quantity', message: 'Required.' }] : [], approvalReasons: approvalScenario ? ['UNPLANNED_RECEIPT'] : [] }] })
    }
    if (path === '/api/goods-receipts/import') {
      imports++
      const body = request.postData()
      for (const value of ['supplier-1', ...(approvalScenario ? [] : ['plan-1']), '000123', '000456', 'Giao theo kế hoạch']) assert.ok(body.includes(value))
      return json({ id: 'receipt-1', receiptNumber: 'PN-0001', status: 'DRAFT' })
    }
    if (path === '/api/goods-receipts/receipt-1/submit') {
      submissions++
      if (submitFails) return json({ detail: 'Không gửi duyệt được, hãy thử lại.' }, 409)
      return json({ id: 'receipt-1', receiptNumber: 'PN-0001', status: 'PENDING_APPROVAL' })
    }
    if (path === '/api/goods-receipts/receipt-1') return json({ id: 'receipt-1', receiptNumber: 'PN-0001',
      ...header, supplierName: 'Nhà cung cấp thử nghiệm', status: 'DRAFT', sourceType: 'EXCEL_TEMPLATE', items: [], subtotalAmount: 0, totalAmount: 0 })
    return json(path.endsWith('/unread-count') ? { count: 0 } : { items: [], page: 1, pageSize: 10, totalCount: 0 })
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + '/agent/purchases/receipts/import')
  const file = { name: 'DonDatHang.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('server-parsed-workbook') }
  await page.locator('#im-file').waitFor({ state: 'attached' }).catch(async error => { console.error(page.url(), await page.locator('body').innerText(), errors); throw error })
  const dialog = page.getByRole('dialog', { name: 'Nhập hàng từ Excel', exact: true })
  assert.equal(await dialog.getByRole('button', { name: 'Kiểm tra dữ liệu', exact: true }).count(), 0)
  assert.equal(await dialog.getByText('Tạo phiếu nhập hàng', { exact: true }).count(), 0)
  assert.equal(await dialog.locator('details').count(), 0)
  await dialog.getByText('Kéo thả file Excel vào đây', { exact: true }).waitFor()
  await mkdir('../outputs/unified-order-receiving-ui', { recursive: true })
  await page.screenshot({ path: '../outputs/unified-order-receiving-ui/upload-desktop.png' })
  for (const [name, errorText] of [['empty.xlsx', 'File chưa có hàng nhập.'], ['missing-supplier.xlsx', 'Không xác định được nhà cung cấp trong file.'], ['server-error.xlsx', 'Mã tra cứu: excel-trace-test']]) {
    await page.locator('#im-file').setInputFiles({ ...file, name })
    await dialog.getByRole('alert').filter({ hasText: errorText }).waitFor()
    assert.equal(await dialog.locator('details, select, textarea, input:not([type="file"])').count(), 0)
    assert.equal(await dialog.getByText('Bổ sung thông tin cho file cũ hoặc tải mẫu theo kế hoạch').count(), 0)
    assert.equal(await dialog.getByRole('button', { name: 'Tạo phiếu nhập hàng', exact: true }).count(), 0)
    assert.equal(await dialog.locator('[aria-current="step"]').innerText(), '1\nTải file')
  }
  await page.screenshot({ path: '../outputs/unified-order-receiving-ui/upload-header-error.png' })
  const previewsBeforeValid = previews
  await page.locator('#im-file').setInputFiles(file)
  await page.getByText('KH-20261201-0001', { exact: true }).waitFor()
  await page.getByText('Nhà cung cấp thử nghiệm', { exact: true }).waitFor()
  await page.getByText('000456', { exact: true }).waitFor()
  assert.equal(previews, previewsBeforeValid + 1)
  assert.ok(await page.getByRole('button', { name: 'Tạo phiếu nhập hàng', exact: true }).isEnabled())
  assert.ok((await dialog.boundingBox()).width >= 980, 'Desktop preview should use the wide receipt layout')
  await dialog.getByRole('columnheader', { name: 'Sản phẩm', exact: true }).waitFor()
  await dialog.getByRole('columnheader', { name: 'Lô / Hạn dùng', exact: true }).waitFor()
  assert.equal(await dialog.getByLabel('Mã chứng từ giao hàng', { exact: true }).count(), 1)
  assert.equal(await dialog.locator('table :is(input, select, textarea)').count(), 0)
  assert.equal(await dialog.locator('details, select, textarea, input:not([type="file"])').count(), 1, 'Only the delivery document code can be edited')
  await mkdir('../outputs/unified-order-receiving-ui', { recursive: true })
  await page.screenshot({ path: '../outputs/unified-order-receiving-ui/preview.png', fullPage: true })
  await page.getByRole('button', { name: 'Quay lại', exact: true }).click()
  await page.getByText('DonDatHang.xlsx', { exact: false }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Kiểm tra dữ liệu', exact: true }).count(), 0)
  const dropData = await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File(['workbook'], 'DonDatHang.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
    return data
  })
  await dialog.getByRole('group', { name: 'Vùng kéo thả file Excel' }).dispatchEvent('drop', { dataTransfer: dropData })
  await dropData.dispose()
  await page.getByText('KH-20261201-0001', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Tạo phiếu nhập hàng', exact: true }).click()
  await page.waitForURL('**/receipts/receipt-1')
  assert.equal(imports, 1)
  await page.goto(base + '/agent/purchases/receipts/import')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Chọn file Excel', exact: true }).waitFor()
  await page.screenshot({ path: '../outputs/unified-order-receiving-ui/upload-mobile.png' })
  await page.locator('#im-file').setInputFiles({ ...file, name: 'empty.xlsx' })
  await dialog.getByRole('alert').filter({ hasText: 'File chưa có hàng nhập.' }).waitFor()
  assert.equal(await dialog.locator('details, select, textarea, input:not([type="file"])').count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await page.screenshot({ path: '../outputs/unified-order-receiving-ui/upload-empty-mobile.png' })
  await page.locator('#im-file').setInputFiles({ ...file, name: 'bad.xlsx' })
  await page.getByText('Lỗi dữ liệu · Dòng Excel 6', { exact: true }).waitFor()
  assert.ok(await page.getByRole('button', { name: 'Tạo phiếu nhập hàng', exact: true }).isDisabled())
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  approvalScenario = true
  for (const fail of [false, true]) {
    submitFails = fail
    await page.goto(base + '/agent/purchases/receipts/import')
    await page.setViewportSize({ width: 900, height: 1050 })
    await page.locator('#im-file').setInputFiles(file)
    await page.getByText('Phiếu nhập cần phê duyệt', { exact: true }).waitFor()
    assert.equal(await dialog.getByRole('columnheader').count(), 5)
    assert.equal(await dialog.locator('[aria-current="step"]').innerText(), '2\nKiểm tra dữ liệu')
    assert.ok(await page.getByRole('button', { name: 'Tạo phiếu và gửi duyệt', exact: true }).isEnabled())
    if (!fail) {
      await page.screenshot({ path: '../outputs/unified-order-receiving-ui/review-approval.png' })
      await dialog.locator('.receipt-import-content').evaluate(el => { el.scrollTop = el.scrollHeight })
      const totalBox = await dialog.getByText('Tổng tiền nhập hàng', { exact: true }).boundingBox()
      const footerBox = await dialog.getByRole('button', { name: 'Quay lại', exact: true }).boundingBox()
      assert.ok(totalBox && footerBox && totalBox.y + totalBox.height < footerBox.y, 'Total must be visible above the fixed footer')
      await page.screenshot({ path: '../outputs/unified-order-receiving-ui/review-approval-footer.png' })
      await page.setViewportSize({ width: 390, height: 844 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      await page.screenshot({ path: '../outputs/unified-order-receiving-ui/review-mobile.png' })
    }
    await page.getByRole('button', { name: 'Tạo phiếu và gửi duyệt', exact: true }).click()
    await page.waitForURL('**/receipts/receipt-1')
    if (fail) await page.getByText(/Đã lưu phiếu nháp PN-0001, nhưng chưa gửi duyệt được/).waitFor()
  }
  assert.equal(imports, 3, 'Submission failure must not create a second draft')
  assert.equal(submissions, 2)
  maySubmit = false
  await page.goto(base + '/agent/purchases/receipts/import')
  await page.locator('#im-file').setInputFiles(file)
  await page.getByText('Phiếu nhập cần phê duyệt', { exact: true }).waitFor()
  assert.equal(await dialog.getByRole('button', { name: 'Tạo phiếu và gửi duyệt', exact: true }).count(), 0)
  assert.ok(await dialog.getByRole('button', { name: 'Tạo phiếu nhập hàng', exact: true }).isEnabled())
  assert.deepEqual(errors, [])
  console.log('PASS: automatic validation on file selection and drag/drop; file-only workflow, no fallback form on empty/header errors or preview, retry, resolved header submission, invalid rows blocked, mobile layout, approval submission, submission failure preserves draft, submit permission')
} finally {
  await browser.close()
}
