import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5189'
const stamp = '2026-12-10T09:45:00Z'
const permissions = ['INVENTORY.READ', 'INVENTORY.OPEN_PACKAGES', 'STOCK_ADJUSTMENTS.CREATE', 'COUNTER_SALES.PREVIEW', 'COUNTER_SALES.SELL', 'CATALOG.READ', 'REPORTS.READ']
const product = { id: 'sp-1', sku: 'NPK', name: 'Đầu Trâu NPK 16-16-8+13S', categoryId: 'cat-1', categoryName: 'Phân bón', imageUrl: null, fromPrice: 12000 }
const empty = { items: [], totalCount: 0, totalPages: 0, page: 1, pageSize: 10 }
const paged = items => ({ ...empty, items, totalCount: items.length, totalPages: items.length ? 1 : 0 })
const requests = []
let activePage
let adjustment
let stock = 150
let opened = false
let staleOpening = false
async function fixture(role) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'ui-test'))
  await context.route('**/api/**', async route => {
    const r = route.request(), url = new URL(r.url()), path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    requests.push({ path, method: r.method(), data: r.method() === 'POST' && r.headers()['content-type']?.includes('application/json') ? r.postDataJSON() : null, url })
    const json = data => route.fulfill({ json: data }).catch(() => {})
    if (path.includes('realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: role, fullName: 'Người kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, storeId: 'store', permissions })
    if (path.endsWith('unread-count')) return json({ count: 0 })
    if (path === '/api/files/stock-adjustment-proofs') return json({ url: 'https://example.test/proof.png' })
    if (path.includes('valuation')) return json({ rows: [], totals: { stockValue: stock * 8880, expiredValue: 0 } })
    if (path.includes('counter-sales') && path.includes('today')) return json({ date: '2026-12-10', paidSalesRevenue: 0, completedOrderCount: 0, receivedAmount: 0, creditSalesAmount: 0 })
    if (path === '/api/catalog/categories') return json([])
    if (path === '/api/catalog/products') return json(paged([product]))
    if (path === '/api/catalog/products/sp-1') return json({ ...product, packagings: [{ id: 'kg', unitName: 'Kilogram', symbol: 'kg', conversionToBase: 1, isBaseUnit: true, price: 12000 }], ingredients: [] })
    if (path === '/api/counter-sales/products/sp-1') return json({ product: { ...product,
      packagings: [{ id: 'kg', unitName: 'Kilogram', symbol: 'kg', conversionToBase: 1, isBaseUnit: true, price: 12000 }], ingredients: [] },
      stock: [{ productPackagingId: 'kg', availableQuantity: opened ? 50 : 0, hasUnconfirmedLots: false }] })
    if (path === '/api/inventory/stock-summary') return json(paged([{ storeProductId: product.id, sku: product.sku, productName: product.name, baseUnit: 'KG', onHandBaseQuantity: stock, reservedBaseQuantity: 0, availableBaseQuantity: stock, sellableAvailableBaseQuantity: stock, stockValue: stock * 8880, lotCount: 1 }]))
    if (path === '/api/inventory/lots') {
      assert.equal(url.searchParams.get('hasStock'), 'true')
      return json(paged([{ id: 'lot-1', storeProductId: product.id, sku: product.sku, lotNumber: 'DAUTRA2612B-11', expiryDate: '2028-12-04', status: 'ACTIVE', quantityOnHand: stock, quantityReserved: 0, quantityAvailable: stock, averageUnitCost: 8880, totalCostValue: stock * 8880, packaging: { confirmed: true, packagingId: 'bag', unitCode: 'BAG', baseUnit: 'KG', conversionToBase: 50, wholePackageCount: 2, looseBaseQuantity: stock - 100, availableWholePackageCount: 2, availableLooseBaseQuantity: stock - 100, wholeReservedBaseQuantity: 0, looseReservedBaseQuantity: 0, version: 1 } }]))
    }
    if (path === '/api/inventory/adjustments' && r.method() === 'POST') {
      const body = r.postDataJSON(), line = body.lines[0]
      assert.equal(body.evidenceImageUrl, 'https://example.test/proof.png')
      assert.equal(line.quantityDeltaBase, -5); assert.equal(line.wholePackageCount, 2); assert.equal(line.looseBaseQuantity, 45)
      adjustment = { id: 'adj-1', number: 'ADJ-20261210-0001', status: 'PENDING_APPROVAL', reasonCode: body.reasonCode, note: body.note, createdBy: role, createdByName: 'Nhân viên bán hàng', createdAt: stamp,
        lines: [{ inventoryLotId: 'lot-1', productName: product.name, lotNumber: 'DAUTRA2612B-11', baseUnit: 'KG', conversion: 50, packageUnit: 'BAG', delta: -5, estimatedValue: 44400, snapshot: { quantity: 150, version: 1, whole: 2, loose: 50, countedWhole: 2, countedLoose: 45 } }] }
      return json({ id: adjustment.id, movementNumber: adjustment.number, status: 'DRAFT' })
    }
    if (path === '/api/inventory/adjustments') {
      const term = (url.searchParams.get('search') || '').toLowerCase()
      const status = url.searchParams.get('status')
      const rows = adjustment && (!status || status === adjustment.status)
        && (!term || [adjustment.number, adjustment.createdByName, ...adjustment.lines.flatMap(l => [l.productName, l.lotNumber])].some(v => v.toLowerCase().includes(term))) ? [adjustment] : []
      return json({ ...paged(rows), summary: { pendingApproval: rows.filter(r => r.status === 'PENDING_APPROVAL').length, approved: rows.filter(r => r.status === 'APPROVED').length, rejected: rows.filter(r => r.status === 'REJECTED').length } })
    }
    if (path === '/api/inventory/adjustments/adj-1/approve') { assert.equal(role, 'STORE_OWNER'); stock = 145; adjustment.status = 'APPROVED'; return json(adjustment) }
    if (path === '/api/inventory/adjustments/adj-1/reject') { assert.equal(role, 'STORE_OWNER'); assert.ok(r.postDataJSON().note); adjustment.status = 'REJECTED'; return json(adjustment) }
    if (path === '/api/counter-sales/preview') return json({ totalAmount: 12000, items: r.postDataJSON().items.map(i => ({ ...i, sku: product.sku, productName: product.name, quantity: i.quantity, conversionToBase: 1, baseQuantity: i.quantity, unitPrice: 12000, suggestedUnitPrice: 12000, lineTotalAmount: i.quantity * 12000, lots: [], shortageBaseQuantity: opened ? 0 : i.quantity })) })
    if (path === '/api/inventory/packaging/open-plan') {
      const plan = { storeProductId: product.id, quantityBase: 1, wholeQuantityBase: 0, baseUnit: 'KG', packageUnit: 'BAG', conversion: 50, availableLoose: 0, shortage: 0, lines: [{ lotId: 'lot-1', lotNumber: 'DAUTRA2612B-11', expiryDate: '2028-12-04', packageCount: 1, version: 1 }] }
      if (r.method() === 'POST') {
        assert.equal(r.postDataJSON().lines[0].packageCount, 1)
        if (staleOpening) return route.fulfill({ status: 409, json: { title: 'Conflict', detail: 'Tồn hoặc đề xuất mở bao đã thay đổi.' } })
        opened = true
      }
      return json(plan)
    }
    return json(empty)
  })
  const page = await context.newPage()
  activePage = page
  page.on('pageerror', e => { throw e })
  return { context, page }
}
const output = new URL('../../output/inventory-approval/', import.meta.url)
await mkdir(output, { recursive: true })
try {
  const staff = await fixture('SALES_STAFF')
  await staff.page.goto(`${base}/sales/inventory`)
  await staff.page.getByRole('button', { name: `Thao tác tồn kho ${product.name}` }).click()
  await staff.page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
  await staff.page.getByRole('button', { name: 'Thao tác lô DAUTRA2612B-11' }).click()
  await staff.page.getByRole('menuitem', { name: 'Điều chỉnh kho', exact: true }).click()
  await staff.page.getByRole('spinbutton', { name: 'Hàng lẻ sau đối chiếu' }).fill('45')
  await staff.page.getByRole('textbox', { name: 'Ghi chú' }).fill('Phát hiện hao hụt 5 kg trong quá trình bán lẻ.')
  await staff.page.getByLabel('Minh chứng (không bắt buộc)').setInputFiles({ name: 'count.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64') })
  assert.ok(await staff.page.getByText('-44.400').count() || await staff.page.getByText(/44.400/).count())
  await staff.page.screenshot({ path: new URL('request-popup.png', output).pathname.replace(/^\//, ''), fullPage: true })
  await staff.page.getByRole('button', { name: 'Gửi duyệt', exact: true }).click()
  await staff.page.getByText(/Đã gửi yêu cầu/).waitFor()
  assert.equal(stock, 150)
  await staff.page.goto(`${base}/agent/inventory?section=history&tab=adjustments`)
  await staff.page.getByRole('button', { name: 'Thao tác yêu cầu ADJ-20261210-0001' }).click()
  await staff.page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
  assert.equal(await staff.page.getByRole('button', { name: 'Phê duyệt', exact: true }).count(), 0)
  await staff.context.close()
  console.log('PASS Staff submits counted whole/loose quantities without changing stock and cannot approve')

  const owner = await fixture('STORE_OWNER')
  await owner.page.goto(`${base}/agent/inventory?section=history&tab=adjustments`)
  await owner.page.getByRole('region', { name: 'Tổng hợp yêu cầu điều chỉnh kho' }).waitFor()
  await owner.page.getByPlaceholder('Tìm mã yêu cầu, sản phẩm, số lô hoặc người tạo…').fill('no-matching-request')
  await owner.page.getByText('Không có yêu cầu phù hợp với bộ lọc.', { exact: true }).waitFor()
  await owner.page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await owner.page.getByRole('button', { name: 'Thao tác yêu cầu ADJ-20261210-0001' }).waitFor()
  await owner.page.getByLabel('Trạng thái', { exact: true }).selectOption('REJECTED')
  await owner.page.getByText('Không có yêu cầu phù hợp với bộ lọc.', { exact: true }).waitFor()
  await owner.page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  await owner.page.getByRole('button', { name: 'Thao tác yêu cầu ADJ-20261210-0001' }).waitFor()
  await owner.page.screenshot({ path: new URL('request-list.png', output).pathname.replace(/^\//, ''), fullPage: true })
  await owner.page.getByRole('button', { name: 'Thao tác yêu cầu ADJ-20261210-0001' }).click()
  await owner.page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
  await owner.page.screenshot({ path: new URL('review-popup.png', output).pathname.replace(/^\//, ''), fullPage: true })
  await owner.page.getByRole('button', { name: 'Từ chối', exact: true }).click()
  await owner.page.getByText('Nhập lý do từ chối.', { exact: true }).waitFor()
  assert.equal(stock, 150)
  await owner.page.getByRole('button', { name: 'Phê duyệt', exact: true }).click()
  await owner.page.getByRole('table', { name: 'Danh sách yêu cầu điều chỉnh kho' }).getByText('Đã duyệt', { exact: true }).waitFor()
  assert.equal(stock, 145)
  await owner.context.close()
  console.log('PASS Owner sees before/after quantities and approval updates stock')

  const counter = await fixture('SALES_STAFF')
  await counter.page.goto(`${base}/sales/counter-sales`)
  await counter.page.getByTitle(product.name, { exact: true }).click()
  await counter.page.getByRole('button', { name: 'Xem đề xuất mở bao', exact: true }).click()
  await counter.page.getByText('Lô DAUTRA2612B-11', { exact: true }).waitFor()
  await counter.page.screenshot({ path: new URL('opening-suggestion.png', output).pathname.replace(/^\//, ''), fullPage: true })
  staleOpening = true
  await counter.page.getByRole('button', { name: 'Xác nhận đã mở bao', exact: true }).click()
  await counter.page.getByRole('button', { name: 'Tải lại đề xuất', exact: true }).waitFor()
  assert.equal(await counter.page.getByRole('button', { name: 'Xác nhận đã mở bao', exact: true }).isDisabled(), true)
  staleOpening = false
  await counter.page.getByRole('button', { name: 'Tải lại đề xuất', exact: true }).click()
  const refreshed = counter.page.waitForResponse(r => new URL(r.url()).pathname === '/api/counter-sales/preview')
  await counter.page.getByRole('button', { name: 'Xác nhận đã mở bao', exact: true }).click()
  await refreshed
  await counter.page.getByRole('button', { name: 'Xem đề xuất mở bao', exact: true }).waitFor({ state: 'detached' })
  assert.equal(opened, true)
  assert.ok(requests.filter(r => r.path === '/api/counter-sales/preview').length >= 2)
  await counter.context.close()
  console.log('PASS Counter sale automatically proposes lot/package count, blocks stale confirmation and refreshes stock after opening')
} catch (e) {
  console.error('URL', activePage?.url(), 'BODY', (await activePage?.locator('body').innerText())?.slice(0, 4000), 'REQUESTS', requests.map(r => r.path))
  throw e
} finally { await browser.close() }
