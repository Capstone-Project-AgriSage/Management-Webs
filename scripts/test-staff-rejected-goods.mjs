import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
try {
  for (const granted of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
    await context.addInitScript(() => localStorage.setItem('agrisage_token', 'staff-rejected-test'))
    let handled = 0, payload
    const receipt = () => ({ id: 'receipt', receiptNumber: 'GR-STAFF', status: 'CONFIRMED', sourceType: 'MANUAL',
      supplierId: 'supplier', supplierName: 'An Phú', receivedAt: '2026-12-11', createdBy: 'owner', totalAmount: 2800000,
      items: [{ id: 'line', storeProductId: 'product', productPackagingId: 'bag', productName: 'Phân hữu cơ', sku: 'HUUCO',
        packagingName: 'Bao 20 kg', unitName: 'Bao', unitCode: 'BAG', receivedQuantity: 30, acceptedQuantity: 28,
        rejectedQuantity: 2, returnedRejectedQuantity: handled, replacementRequestedQuantity: 0, baseQuantity: 560,
        conversionToBaseSnapshot: 20, supplierLotNumber: 'H2606-07', purchaseUnitCost: 100000, lineTotalAmount: 2800000 }] })
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      if (!path.startsWith('/api/')) return route.continue()
      const json = data => route.fulfill({ json: data })
      if (path.includes('/realtime/')) return route.abort()
      if (path === '/api/auth/me') return json({ id: 'staff', role: 'SALES_STAFF', status: 'ACTIVE', fullName: 'Nhân viên' })
      if (path === '/api/me/permissions') return json({ permissions: ['GOODS_RECEIPTS.READ', ...(granted ? ['GOODS_RECEIPTS.UPDATE'] : [])] })
      if (path === '/api/goods-receipts/receipt') return json(receipt())
      if (path.endsWith('/rejected-returns')) { payload = route.request().postDataJSON(); handled = 2; return json(receipt()) }
      return json(path.endsWith('/unread-count') ? { count: 0 } : { items: [], totalPages: 1, totalCount: 0 })
    })
    const page = await context.newPage(), errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(base + '/agent/purchases/receipts/receipt')
    await page.getByText('GR-STAFF', { exact: true }).first().waitFor()
    const action = page.getByRole('button', { name: 'Xử lý hàng lỗi', exact: true })
    if (granted) {
      await action.click()
      const modal = page.getByRole('dialog', { name: 'Xử lý hàng lỗi', exact: true })
      await modal.getByRole('radio', { name: /^Trả hàng, không giao bù/ }).check()
      await modal.getByRole('textbox').fill('Trả 2 bao bị hỏng cho nhà cung cấp')
      await modal.getByRole('button', { name: 'Xác nhận xử lý', exact: true }).click()
      await modal.waitFor({ state: 'detached' })
      assert.equal(payload.lines[0].quantity, 2)
      assert.equal(payload.resolution, 'RETURN')
      assert.equal(await action.count(), 0)
    } else assert.equal(await action.count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Đảo phiếu nhập', exact: true }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Trả hàng đã nhập kho', exact: true }).count(), 0)
    assert.deepEqual(errors, [])
    await context.close()
  }
  console.log('PASS staff can handle rejected goods with UPDATE, action disappears when handled/revoked, stock reversal actions stay restricted')
} finally { await browser.close() }
