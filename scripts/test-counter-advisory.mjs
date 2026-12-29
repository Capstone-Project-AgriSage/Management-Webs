import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
// Advice at the counter (ADVISORY.md section 7b), API faked: problem -> field -> products -> the order being put together.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const paged = (items, page = 1, totalCount = items.length, pageSize = 6) => ({ items, page, pageSize, totalCount, totalPages: Math.max(1, Math.ceil(totalCount / pageSize)) })
const packs = [{ id: 'bottle', unitName: 'Chai', packagingName: 'Chai 250 ml', conversionToBase: 1, isBaseUnit: true, price: 100000 }, { id: 'box', unitName: 'Thùng', packagingName: 'Thùng 10 chai', conversionToBase: 10, isBaseUnit: false, price: 900000 }]
const names = { anvil: 'Anvil 5SC', out: 'Thuốc hết hàng', npk: 'Phân NPK 16-16-8' }
const problems = [{ id: 'blast', code: 'LEAF_BLAST', name: 'Leaf blast', problemType: 'DISEASE', summary: 'Vết hình thoi', cropType: 'RICE' }, { id: 'rot', code: 'DURIAN_ROT', name: 'Thối gốc chảy nhựa', problemType: 'DISEASE', summary: null, cropType: 'DURIAN' }]
const product = (id, group, stockStatus, plan) => ({ storeProductId: id, productId: id, name: names[id], sku: id, imageUrl: null, group, rankOrder: 1, reason: 'Lý do gợi ý', registrationSource: group === 'PROTECTION' ? 'TT 75/2025, tr. 205' : null, doseText: '1 lít/ha.', applications: 2, preHarvestDays: group === 'PROTECTION' ? 14 : null, growthStages: [], stockStatus, plan })
let checks = 0
const pass = message => { checks++; console.log('PASS ' + message) }

async function open(width, permissions = ['COUNTER_SALES.SELL', 'COUNTER_SALES.PREVIEW', 'ORDERS.CREATE']) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'counter-advice-test'))
  const state = { searches: [], advice: [], previews: [], failAdvice: false, errors: [] }
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = data => route.fulfill({ json: data })
    if (path.includes('realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'staff', role: 'SALES_STAFF', fullName: 'Bán hàng', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'SALES_STAFF', permissions })
    if (path.endsWith('unread-count')) return json({ count: 0 })
    if (path.includes('counter-sales-today')) return json({ date: '2026-12-29', paidSalesRevenue: 0, completedOrderCount: 0, receivedAmount: 0, creditSalesAmount: 0 })
    if (path === '/api/catalog/categories') return json([])
    if (path === '/api/catalog/products') return json(paged([], 1, 0, 8))
    if (path === '/api/advisory/problems') {
      const query = Object.fromEntries(url.searchParams); state.searches.push(query)
      return json(paged(problems.filter(p => !query.cropType || p.cropType === query.cropType)))
    }
    if (path === '/api/advisory/recommendations') {
      const body = route.request().postDataJSON(); state.advice.push(body)
      if (state.failAdvice) return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
      const plan = body.areaSqm ? { baseQuantity: 12, totalAmount: 1100000, lines: [{ productPackagingId: 'box', packagingName: 'Thùng 10 chai', quantity: 1, unitPrice: 900000, lineAmount: 900000 }, { productPackagingId: 'bottle', packagingName: 'Chai 250 ml', quantity: 2, unitPrice: 100000, lineAmount: 200000 }] } : null
      const empty = body.diseaseId === 'rot'
      return json({ sessionId: null, problem: { id: body.diseaseId, code: 'X', name: 'X', symptoms: 'Vết hình thoi, tâm xám trắng', cropType: 'RICE' }, careGuidance: [{ id: 'c', type: 'CULTURAL', title: 'Giảm bón đạm', instructions: 'Ngưng bón đạm.', precautions: null, rankOrder: 1 }],
        protection: empty ? [] : [product('anvil', 'PROTECTION', 'ENOUGH', plan), product('out', 'PROTECTION', 'OUT_OF_STOCK', plan)], nutrition: empty ? [] : [product('npk', 'NUTRITION', 'NOT_ENOUGH', null)],
        emptyReason: empty ? 'NO_APPROVED_PRODUCT' : null, safetyNote: 'Đọc kỹ nhãn trước khi dùng.' })
    }
    if (path.startsWith('/api/counter-sales/products/')) {
      const id = path.split('/').pop()
      return json({ product: { id, sku: id, name: names[id], imageUrl: null, fromPrice: 100000, packagings: packs, ingredients: [] }, stock: packs.map(p => ({ productPackagingId: p.id, availableQuantity: 5, hasUnconfirmedLots: false })) })
    }
    if (path === '/api/counter-sales/preview') {
      const body = route.request().postDataJSON(); state.previews.push(body)
      const items = body.items.map(i => { const price = packs.find(p => p.id === i.productPackagingId).price; return { ...i, suggestedUnitPrice: price, unitPrice: price, lineAmount: price * i.quantity, lineTotalAmount: price * i.quantity, shortageBaseQuantity: 0, lots: [] } })
      return json({ items, subtotalAmount: 0, totalAmount: items.reduce((s, i) => s + i.lineAmount, 0) })
    }
    return json(paged([], 1, 0, 10))
  })
  const page = await context.newPage()
  page.on('pageerror', e => state.errors.push(e.message))
  await page.goto(`${base}/sales/counter-sales`)
  return { context, page, state }
}

try {
  for (const width of [1440, 390]) {
    const { context, page, state } = await open(width)
    await page.getByRole('button', { name: 'Tư vấn vật tư', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Tư vấn vật tư' })
    await dialog.getByText('Khách lẻ: tính theo giá bán lẻ', { exact: false }).waitFor()
    await dialog.getByRole('textbox', { name: 'Tìm vấn đề' }).fill('dao on')
    await page.waitForTimeout(500)
    assert.equal(state.searches.at(-1).search, 'dao on')
    await dialog.getByRole('button', { name: /^Đạo ôn/ }).click()

    // Without an area: products, but no quantity.
    const anvil = dialog.getByRole('article', { name: 'Anvil 5SC' })
    await anvil.waitFor()
    assert.deepEqual(state.advice.at(-1), { diseaseId: 'blast', queryText: 'dao on' })
    await anvil.getByText('Nhập diện tích để biết số lượng cần mua.').waitFor()
    await anvil.getByText('Cách ly 14 ngày').waitFor()
    await anvil.getByText('Đăng ký: TT 75/2025, tr. 205').waitFor()

    // A bad area never reaches the server.
    const area = dialog.getByRole('textbox', { name: 'Diện tích' })
    for (const bad of ['0', 'abc', '101']) {
      await area.fill(bad); await dialog.getByRole('button', { name: 'Tính số lượng' }).click()
      await dialog.getByText('Diện tích phải lớn hơn 0 và tối đa 100 ha.').waitFor()
    }
    assert.equal(state.advice.length, 1)

    await area.fill('1,5')
    await dialog.getByRole('combobox', { name: 'Giai đoạn lúa' }).selectOption('TILLERING')
    await dialog.getByRole('button', { name: 'Tính số lượng' }).click()
    await anvil.getByText('1 × Thùng 10 chai + 2 × Chai 250 ml').waitFor()
    assert.deepEqual(state.advice.at(-1), { diseaseId: 'blast', areaSqm: 15000, growthStage: 'TILLERING', queryText: 'dao on' })
    assert.equal(await dialog.getByRole('article', { name: 'Thuốc hết hàng' }).getByRole('button').isDisabled(), true)
    assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth), false)
    if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/counter-advisory-${width}.png` })

    // The whole plan goes into the order once; a product without a plan asks for a packaging.
    await anvil.getByRole('button', { name: 'Thêm vào đơn' }).click()
    await anvil.getByRole('button', { name: 'Đã thêm vào đơn' }).waitFor()
    assert.equal(await anvil.getByRole('button', { name: 'Đã thêm vào đơn' }).isDisabled(), true)
    const npk = dialog.getByRole('article', { name: 'Phân NPK 16-16-8' })
    await npk.getByRole('button', { name: 'Chọn quy cách' }).click()
    await npk.getByRole('button', { name: /Chai 250 ml/ }).click()
    await npk.getByRole('button', { name: 'Đã thêm vào đơn' }).waitFor()
    await dialog.getByRole('button', { name: 'Đóng' }).click()
    await page.waitForTimeout(700)
    assert.deepEqual(state.previews.at(-1).items, [
      { storeProductId: 'anvil', productPackagingId: 'box', quantity: 1 }, { storeProductId: 'anvil', productPackagingId: 'bottle', quantity: 2 }, { storeProductId: 'npk', productPackagingId: 'bottle', quantity: 1 }])
    await page.getByText('1.200.000 đ').first().waitFor()

    // Another crop: no rice stage; nothing approved; a failed call can be retried.
    await page.getByRole('button', { name: 'Tư vấn vật tư', exact: true }).click()
    await dialog.getByRole('combobox', { name: 'Cây trồng' }).selectOption('DURIAN')
    await dialog.getByRole('button', { name: /^Thối gốc/ }).click()
    await dialog.getByText('Chưa có sản phẩm nào được duyệt cho vấn đề này.').waitFor()
    assert.equal(await dialog.getByRole('combobox', { name: 'Giai đoạn lúa' }).count(), 0)
    state.failAdvice = true
    await dialog.getByRole('button', { name: 'Tính số lượng' }).click()
    await dialog.getByRole('alert').waitFor()
    state.failAdvice = false
    await dialog.getByRole('button', { name: 'Tính số lượng' }).click()
    await dialog.getByText('Chưa có sản phẩm nào được duyệt cho vấn đề này.').waitFor()
    assert.deepEqual(state.errors, [])
    pass(`${width}px: problem, field, products and the exact proposed packagings in the order`)
    await context.close()
  }
  const { context, page } = await open(1440, ['ORDERS.CREATE', 'COUNTER_SALES.SELL'])
  await page.waitForTimeout(1500)
  assert.equal(await page.getByRole('button', { name: 'Tư vấn vật tư', exact: true }).count(), 0)
  pass('No advice button without COUNTER_SALES.PREVIEW')
  await context.close()
} finally { await browser.close() }
console.log(`Counter advisory: ${checks} checks passed`)