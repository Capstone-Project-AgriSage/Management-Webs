import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE || 'D:/Capstone/outputs/dashboard-review/node_modules/playwright/index.mjs').href)
const browser = await chromium.launch({ headless: true })
const rule = { id: 'r1', name: 'Vụ Đông Xuân 2026–2027', cropType: 'RICE', region: 'Đồng bằng sông Cửu Long', startsOn: '2026-12-20', endsOn: '2027-03-31', prepareDays: 14, isActive: true, version: 1,
  items: [{ storeProductId: 'sp1', sku: 'BEAM-75WP-10G', productName: 'Beam 75WP', baseUnit: 'PACK', priority: 'HIGH', targetStockLevelBase: 600 }] }
let saved
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'test'))
  await context.route('**/api/**', route => {
    const p = new URL(route.request().url()).pathname
    if (!p.startsWith('/api/')) return route.continue()
    const json = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
    const paged = items => ({ items, totalCount: items.length, totalPages: 1, page: 1, pageSize: 10 })
    if (p === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (p === '/api/me/permissions') return json({ permissions: ['SEASONAL_RULES.READ', 'SEASONAL_RULES.MANAGE'] })
    if (p === '/api/inventory/seasonal-rules') return json({ ...paged([rule]), summary: { total: 1, active: 1, upcoming: 1, ended: 0 } })
    if (p === '/api/inventory/seasonal-rules/r1') {
      if (route.request().method() === 'PUT') saved = route.request().postDataJSON()
      return json(rule)
    }
    if (p === '/api/inventory/stock-summary') return json(paged([{ storeProductId: 'sp1', onHandBaseQuantity: 400, packaging: { confirmed: true, wholePackageCount: 20, looseBaseQuantity: 0 },
      baseUnit: 'PACK', displayPackaging: { unitCode: 'BOX', conversionToBase: 20 } }]))
    if (p === '/api/store-products/sp1') return json({ id: 'sp1', name: 'Beam 75WP', baseUnit: 'PACK', minStockLevelBase: 200,
      replenishment: { targetStockLevelBase: 400 }, displayPackaging: { unitCode: 'BOX', conversionToBase: 20, basePackagingName: 'Gói 10 g', levels: [{ unitCode: 'BOX', conversionToBase: 20 }, { unitCode: 'PACK', conversionToBase: 1 }] } })
    if (p.includes('realtime')) return route.abort()
    return json(paged([]))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', e => { errors.push(e.message); console.log('PAGE ERROR', e.message) })
  page.on('console', m => { if (m.type() === 'error') console.log(m.text()) })
  await page.goto((process.env.UI_TEST_URL || 'http://127.0.0.1:5173') + '/agent/inventory/planning?section=seasonal-rules')
  await page.getByRole('button', { name: rule.name, exact: true }).click()
  await page.getByRole('button', { name: 'Sửa quy tắc', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const quantity = dialog.getByRole('spinbutton', { name: 'Tồn mục tiêu Beam 75WP', exact: true })
  await page.waitForFunction(() => document.querySelector('input[aria-label="Tồn mục tiêu Beam 75WP"]')?.value === '30')
  await dialog.getByText('20 hộp', { exact: true }).waitFor()
  assert.match(await dialog.innerText(), /20 hộp/)
  assert.match(await dialog.innerText(), /06\/12\/2026|6\/12\/2026/)
  await quantity.fill('31')
  await dialog.getByRole('combobox', { name: 'Đơn vị tồn mục tiêu Beam 75WP', exact: true }).selectOption('1')
  assert.equal(await quantity.inputValue(), '620')
  await dialog.getByRole('combobox', { name: 'Đơn vị tồn mục tiêu Beam 75WP', exact: true }).selectOption('20')
  assert.equal(await quantity.inputValue(), '31')
  await quantity.fill('0.01')
  assert.equal(await quantity.getAttribute('aria-invalid'), 'true')
  await dialog.getByRole('button', { name: 'Lưu quy tắc', exact: true }).click()
  assert.equal(saved, undefined)
  await quantity.fill('30')
  await page.screenshot({ path: 'D:/Capstone/outputs/seasonal-rule-form-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await dialog.evaluate(el => el.scrollWidth > el.clientWidth), false)
  await page.screenshot({ path: 'D:/Capstone/outputs/seasonal-rule-form-mobile.png' })
  await dialog.getByRole('button', { name: 'Lưu quy tắc', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'))
  assert.equal(saved.items[0].targetStockLevelBase, 600)
  assert.equal(saved.cropType, 'RICE')
  assert.deepEqual(errors, [])
  console.log('PASS preparation date, normal target, packaging conversion, invalid fraction, base-unit save, mobile overflow')
} finally { await browser.close() }
