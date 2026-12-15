import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

// Isolated API fixtures: never write to a real product catalog. Adding a unit from the packaging table of a new product.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5173'
let checks = 0
const pass = name => { checks++; console.log(`PASS ${name}`) }

const SEEDED = [
  { id: 'unit-bag', code: 'BAG', name: 'Bao', symbol: 'bao', isActive: true },
  { id: 'unit-bottle', code: 'BOTTLE', name: 'Chai', symbol: 'chai', isActive: true },
]

async function fixture(codes) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'units-test'))
  const state = { units: [...SEEDED], writes: [], conflict: false }
  await context.route('**/api/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const json = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    if (url.pathname === '/api/auth/me') return json({ id: 'test-user', fullName: 'Quản lý kiểm thử', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (url.pathname === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: codes })
    if (url.pathname.endsWith('/unread-count')) return json({ count: 0 })
    if (url.pathname === '/api/units' && req.method() === 'GET') return json({ items: state.units, page: 1, pageSize: 100, totalCount: state.units.length, totalPages: 1 })
    if (url.pathname === '/api/units' && req.method() === 'POST') {
      const body = req.postDataJSON()
      state.writes.push({ path: url.pathname, body })
      if (state.conflict) return json({ title: 'Conflict', detail: `A unit named '${body.name}' already exists.` }, 409)
      const unit = { id: 'unit-new', code: 'CAN', name: body.name, symbol: body.symbol, isActive: true }
      state.units.push(unit)
      return json(unit, 201)
    }
    if (url.pathname === '/api/categories') return json({ items: [{ id: 'cat-1', parentId: null, code: 'PB', name: 'Phân bón', isActive: true }], page: 1, pageSize: 100, totalCount: 1, totalPages: 1 })
    return json({ items: [], page: 1, pageSize: 100, totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  await page.goto(`${base}/agent/products`)
  return { context, page, state, errors }
}

// FormModal does not name its dialog after its title, so the add-unit dialog is found by its heading.
const addUnitDialog = page => page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Thêm đơn vị', exact: true }) })
const unitSelect = (page, row = 1) => page.getByRole('combobox', { name: `Đơn vị dòng ${row}`, exact: true })

async function openUnitList(page, row = 1) {
  await unitSelect(page, row).click()
  return page.getByRole('listbox', { name: `Đơn vị dòng ${row}` })
}

try {
  const owner = await fixture(['PRODUCTS.READ', 'PRODUCTS.CREATE', 'STORE_PRODUCTS.READ', 'CATEGORIES.READ', 'BRANDS.READ', 'UNITS.READ'])
  const { page, state } = owner
  await page.getByRole('button', { name: 'Thêm sản phẩm' }).click()
  const product = page.getByRole('dialog', { name: 'Thêm sản phẩm' })
  await product.waitFor()

  // The add option closes every unit list.
  let list = await openUnitList(page)
  const labels = await list.getByRole('option').allTextContents()
  assert.deepEqual(labels, ['Chọn đơn vị', 'Bao (bao)', 'Chai (chai)', '+ Thêm đơn vị…'])
  if (process.env.UI_SCREENSHOT_DIR) { await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true }); await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/unit-list.png` }) }
  pass('unit list ends with "Thêm đơn vị…"')

  // Picking it opens the dialog and does not change the row.
  await list.getByRole('option', { name: '+ Thêm đơn vị…' }).click()
  const dialog = addUnitDialog(page)
  await dialog.waitFor()
  assert.equal(await page.getByRole('dialog').count(), 1)
  assert.equal(await page.locator('.modal-overlay[inert] [aria-label="Đơn vị dòng 1"]').inputValue(), '')
  if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/unit-add-dialog.png` })
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  assert.equal(state.writes.length, 0)
  pass('empty name is refused before any request')

  // A name the server already has: the dialog stays open with the Vietnamese message.
  state.conflict = true
  await dialog.getByRole('textbox', { name: /^Tên đơn vị/ }).fill('Can')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await page.getByText("Đơn vị 'Can' đã có trong danh sách.").waitFor()
  assert.equal(await dialog.isVisible(), true)
  assert.equal(state.writes.length, 1)
  state.conflict = false
  pass('a duplicate name shows the translated message and keeps the dialog')

  // Success: trimmed payload (no code), the row takes the new unit, the product dialog is untouched.
  await dialog.getByRole('textbox', { name: /^Tên đơn vị/ }).fill('  Can ')
  await dialog.getByRole('textbox', { name: 'Ký hiệu' }).fill(' can ')
  await dialog.getByRole('button', { name: 'Lưu', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.deepEqual(state.writes.at(-1).body, { name: 'Can', symbol: 'can' })
  assert.equal(await unitSelect(page).inputValue(), 'unit-new')
  assert.equal(await product.isVisible(), true)
  pass('the new unit is created without a code and selected in its row')

  // A second row sees the new unit; the one used by row 1 stays unavailable there.
  await page.getByRole('button', { name: 'Thêm quy cách', exact: true }).click()
  list = await openUnitList(page, 2)
  const second = await list.getByRole('option').allTextContents()
  assert.deepEqual(second, ['Chọn đơn vị', 'Bao (bao)', 'Chai (chai)', 'Can (can)', '+ Thêm đơn vị…'])
  assert.equal(await list.getByRole('option', { name: 'Can (can)' }).getAttribute('aria-disabled'), 'true')
  await page.keyboard.press('Escape')
  pass('another row lists the new unit, already used ones disabled')

  assert.deepEqual(owner.errors, [])
  await owner.context.close()

  // Escape closes only the add-unit dialog, not the product dialog under it.
  const escape = await fixture(['PRODUCTS.READ', 'PRODUCTS.CREATE', 'STORE_PRODUCTS.READ', 'CATEGORIES.READ', 'BRANDS.READ', 'UNITS.READ'])
  await escape.page.getByRole('button', { name: 'Thêm sản phẩm' }).click()
  list = await openUnitList(escape.page)
  await list.getByRole('option', { name: '+ Thêm đơn vị…' }).click()
  const inner = addUnitDialog(escape.page)
  await inner.waitFor()
  await escape.page.keyboard.press('Escape')
  await inner.waitFor({ state: 'hidden' })
  assert.equal(await escape.page.getByRole('dialog', { name: 'Thêm sản phẩm' }).isVisible(), true)
  assert.equal(escape.state.writes.length, 0)
  await escape.context.close()
  pass('Escape closes only the add-unit dialog')

  console.log(`${checks} product unit checks passed`)
} finally {
  await browser.close()
}
