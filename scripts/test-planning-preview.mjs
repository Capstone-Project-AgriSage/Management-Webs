import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const output = process.env.UI_SCREENSHOT_DIR
if (output) await mkdir(output, { recursive: true })
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const packaging = { unitCode: 'BAG', conversionToBase: 50 }
const config = { id: 'sp', name: 'Phân bón demo', sku: 'NPK', storeSku: null, baseUnit: 'KG', displayPackaging: packaging,
  minStockLevelBase: 250, replenishment: { enabled: true, method: 'DEMAND_BASED', leadTimeDays: 7, safetyStockBase: 2500,
    targetCoverageDays: 14, targetStockLevelBase: null, fallbackMinStockLevelBase: null, maxStockLevelBase: null, preferredSupplierId: null } }
const stock = { storeProductId: 'sp', productName: config.name, sku: 'NPK', baseUnit: 'KG', displayPackaging: packaging,
  onHandBaseQuantity: 3000, reservedBaseQuantity: 0, sellableAvailableBaseQuantity: 3000, availableBaseQuantity: 3000,
  stockValue: 100, lotCount: 1, isLowStock: false, nearestExpiryDate: null }
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 1050 } })
    await context.addInitScript(() => localStorage.setItem('agrisage_token', 'preview-test'))
    let failed = false, sparse = false, calls = 0, writes = 0, saved
    const payloads = []
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname
      if (!path.startsWith('/api/')) return route.continue()
      const json = value => route.fulfill({ json: value })
      if (path.includes('/realtime/')) return route.abort()
      if (path === '/api/auth/me') return json({ id: 'owner', role: 'STORE_OWNER', status: 'ACTIVE', fullName: 'Owner' })
      if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: ['INVENTORY.READ', 'STORE_PRODUCTS.UPDATE'] })
      if (path.endsWith('/unread-count')) return json({ count: 0 })
      if (path === '/api/catalog/categories') return json([])
      if (path === '/api/inventory/stock-summary') return json(paged([stock]))
      if (path === '/api/store-products/sp') {
        if (route.request().method() === 'PUT') { writes++; saved = route.request().postDataJSON() }
        return json(config)
      }
      if (path.endsWith('/sp/preview')) {
        calls++
        const body = route.request().postDataJSON(); payloads.push(body)
        if (failed) return route.fulfill({ status: 503, json: { message: 'Không tải được kết quả xem trước.' } })
        const fixed = body.method === 'MIN_MAX'
        const safety = fixed ? 0 : body.autoSafetyStock ? sparse ? 0 : Math.ceil(250 * body.leadTimeDays) : body.safetyStockBase
        const target = fixed ? body.targetStockLevelBase ?? body.minStockLevelBase : sparse ? body.fallbackMinStockLevelBase : 250 * (body.leadTimeDays + body.targetCoverageDays) + safety
        const threshold = fixed ? body.minStockLevelBase : sparse ? body.fallbackMinStockLevelBase : 250 * body.leadTimeDays + safety
        const shortage = target == null ? null : !fixed || 3000 < threshold ? Math.max(0, Math.ceil((target - 3000) / 50) * 50) : 0
        return json({ effectiveSafetyStockBase: safety, item: { ...stock, sellableBaseQuantity: 3000, pendingBaseQuantity: 0, incomingInTimeBaseQuantity: 0,
          observedDays: sparse ? 5 : 90, saleDays: sparse ? 1 : 30, averageDailySales: sparse ? null : 250, soldBaseQuantity: 22500,
          dataStatus: sparse ? 'INSUFFICIENT_HISTORY' : 'SUFFICIENT', seasons: [], purchasePackagingId: 'bag', purchaseUnit: 'BAG', purchaseConversionToBase: 50,
          method: body.method, targetBaseQuantity: target, suggestedBaseQuantity: shortage, estimatedStockoutDate: sparse ? null : '2026-12-17' },
          orderThresholdBaseQuantity: threshold,
          fromDate: '2026-09-06', toDate: '2026-12-04', generatedAt: '2026-12-05T00:00:00Z' })
      }
      return json(paged([]))
    })
    const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message))
    await page.goto((process.env.UI_TEST_URL || 'http://localhost:5173') + '/agent/inventory')
    await page.getByRole('button', { name: 'Thao tác tồn kho Phân bón demo' }).click()
    await page.getByRole('menuitem', { name: 'Cấu hình nhập hàng' }).click()
    const preview = page.getByRole('region', { name: 'Xem trước kết quả tính toán' })
    await preview.getByText('80 bao', { exact: true }).waitFor()
    assert.equal(await page.getByRole('spinbutton', { name: /Tồn an toàn/ }).count(), 0)
    assert.equal(await page.getByRole('checkbox', { name: 'Tự động tính tồn an toàn' }).count(), 0)
    assert.equal(payloads.at(-1).autoSafetyStock, true)
    const automatic = page.getByRole('radio', { name: 'Theo nhu cầu bán hàng (Tự động)' })
    const manual = page.getByRole('radio', { name: 'Theo mức tồn cố định (Thủ công)' })
    assert.equal(await automatic.isChecked(), true)
    const dialog = page.getByRole('dialog', { name: 'Cấu hình nhập hàng' })
    const advanced = dialog.locator('details')
    assert.equal(await advanced.evaluate(el => el.open), false)
    for (const text of ['5 bao/ngày', '35 bao', '70 bao', '140 bao', '60 bao', '0 bao']) assert.ok((await preview.innerText()).includes(text))
    await page.getByRole('spinbutton', { name: 'Thời gian chờ nhập' }).fill('10')
    await preview.getByText('110 bao', { exact: true }).waitFor()
    assert.equal(payloads.at(-1).leadTimeDays, 10)
    assert.equal(payloads.at(-1).safetyStockBase, 0)
    assert.equal(payloads.at(-1).autoSafetyStock, true)
    if (output) { await preview.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${output}/preview-${mobile ? 'mobile' : 'desktop'}.png` }) }
    await manual.check()
    assert.equal(await page.getByRole('spinbutton', { name: 'Thời gian chờ nhập' }).count(), 0)
    assert.equal(await page.getByText('Cấu hình nâng cao', { exact: true }).count(), 0)
    await page.getByRole('spinbutton', { name: 'Tồn tối thiểu', exact: true }).fill('15')
    await page.getByRole('spinbutton', { name: 'Tồn mục tiêu', exact: true }).fill('40')
    await preview.getByText('40 bao', { exact: true }).waitFor()
    await preview.getByText('Thủ công', { exact: true }).waitFor()
    assert.equal(await preview.getByText('Tốc độ bán trung bình', { exact: true }).count(), 0)
    assert.equal(await preview.getByText('Tồn an toàn', { exact: true }).count(), 0)
    await preview.getByText('Chưa cần nhập thêm hàng.', { exact: true }).waitFor()
    assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
    if (output) await dialog.screenshot({ path: `${output}/manual-${mobile ? 'mobile' : 'desktop'}.png` })
    await automatic.check()
    await preview.getByText('110 bao', { exact: true }).waitFor()
    const before = calls
    await page.getByRole('spinbutton', { name: 'Thời gian chờ nhập' }).fill('-1')
    await preview.getByText(/Nhập thời gian chờ/).waitFor()
    await page.waitForTimeout(450); assert.equal(calls, before)
    failed = true
    await page.getByRole('spinbutton', { name: 'Thời gian chờ nhập' }).fill('7')
    await preview.getByRole('button', { name: 'Thử lại' }).waitFor()
    assert.ok(!(await preview.innerText()).includes('110 bao'))
    failed = false; sparse = true
    await preview.getByRole('button', { name: 'Thử lại' }).click()
    await preview.getByText('Chưa đủ lịch sử bán', { exact: true }).waitFor()
    await page.getByText('Cấu hình nâng cao', { exact: true }).click()
    await page.getByRole('spinbutton', { name: 'Tồn dự phòng khi thiếu lịch sử bán' }).fill('100')
    await preview.getByText('40 bao', { exact: true }).waitFor()
    assert.equal(payloads.at(-1).fallbackMinStockLevelBase, 5000)
    await page.getByRole('checkbox', { name: 'Bật đề xuất nhập hàng' }).uncheck()
    await preview.getByText(/Đây là kết quả mô phỏng/).waitFor()
    assert.equal(writes, 0)
    assert.deepEqual(errors, [])
    await manual.check()
    await page.getByRole('spinbutton', { name: 'Tồn tối thiểu', exact: true }).fill('100')
    const fixedResponse = page.waitForResponse(r => r.url().endsWith('/sp/preview') && r.request().postDataJSON().targetStockLevelBase === 6000)
    await page.getByRole('spinbutton', { name: 'Tồn mục tiêu', exact: true }).fill('120')
    await fixedResponse
    await preview.getByText('120 bao', { exact: true }).waitFor()
    assert.equal(payloads.at(-1).method, 'MIN_MAX')
    assert.equal(payloads.at(-1).minStockLevelBase, 5000)
    await automatic.check()
    await preview.getByText('40 bao', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
    await page.getByRole('heading', { name: 'Cấu hình nhập hàng', exact: true }).waitFor({ state: 'hidden' })
    assert.equal(writes, 1)
    assert.equal(saved.replenishment.autoSafetyStock, true)
    assert.equal(saved.replenishment.safetyStockBase, 2500)
    assert.equal(saved.replenishment.fallbackMinStockLevelBase, 5000)
    await context.close()
    console.log(`PASS ${mobile ? 'mobile' : 'desktop'} preview: live inputs, base conversion, invalid input, error/retry, sparse history, automatic safety and saved base quantities`)
  }
} finally { await browser.close() }
