import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from './built-browser.mjs'

// Browser skill is not listed in this session; use the project's Playwright harness.
// API-intercepted UI checks only. Backend money/stock calculations are covered by PostgreSQL tests.
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const out = new URL('../../output/return-compensation/', import.meta.url)
await mkdir(out, { recursive: true })
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const permissions = ['RETURNS.READ', 'RETURNS.UPDATE', 'RETURNS.COMPLETE_INSPECTION', 'ORDERS.READ', 'INVENTORY.READ',
  'EXCHANGES.READ', 'EXCHANGES.INSPECT', 'EXCHANGES.COMPLETE_INSPECTION']
const when = '2026-12-06T02:00:00Z'
const line = { id: id(3), orderItemId: id(4), inventoryLotId: id(5), returnedBaseQuantity: 1,
  sellingUnitPriceSnapshot: 100000, conversionToBaseSnapshot: 1, returnValue: 100000,
  conditionStatus: 'PENDING_INSPECTION', inventoryDisposition: 'NONE', reasonCode: 'DAMAGED_PRODUCT', inspectionNote: null }
const initialReturn = () => ({ id: id(1), orderId: id(2), returnNumber: 'RT-COMPENSATION', orderNumber: 'OD-TEST',
  customerName: 'Khách kiểm thử', status: 'RECEIVED', requestedAt: when, receivedAt: when,
  totalReturnAmount: 100000, totalDebtAdjustment: 0, totalRefundAmount: 0, items: [structuredClone(line)], refunds: [] })

async function fixture(exchange) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'test.compensation.token'))
  const state = { ret: initialReturn(), posts: [], errors: [], logs: [] }
  const page = await context.newPage()
  page.on('pageerror', e => state.errors.push(e.message))
  page.on('console', message => { if (message.type() === 'error' && !/realtime|negotiate|Failed to load resource/i.test(message.text())) state.logs.push(message.text()) })
  const exchangeResponse = () => ({ id: id(6), orderId: id(2), orderNumber: 'OD-TEST', status: state.ret.status,
    reason: 'Kiểm thử chính sách', replacementAmount: 120000, difference: null, createdAt: when,
    replacementOrderId: null, history: [], method: 'IN_STORE', return: state.ret,
    originalItems: [{ orderItemId: id(4), productName: 'Hàng kiểm thử', packagingName: 'Chai' }], replacements: [] })
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    const json = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) })
    if (path.includes('/realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: id(9), fullName: 'Kiểm thử', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path.endsWith('/returnable')) return json({ items: [{ orderItemId: id(4), sources: [{ inventoryLotId: id(5), lotNumber: 'LOT-ORIGINAL' }] }] })
    if (path === `/api/orders/${id(2)}`) return json({ id: id(2), orderNumber: 'OD-TEST', items: [{ id: id(4), productName: 'Hàng kiểm thử', sku: 'TEST', storeProductId: id(7), packagingName: 'Chai' }] })
    if (path.endsWith('/inspection') && request.method() === 'PUT') {
      const body = request.postDataJSON(); state.posts.push(body)
      const accepted = body.conditionStatus === 'STORE_FAULT' || body.conditionStatus === 'EXPIRED' && body.storeResponsible
      Object.assign(state.ret.items[0], { conditionStatus: accepted ? 'STORE_FAULT' : body.conditionStatus, inspectionNote: body.inspectionNote,
        inventoryDisposition: accepted ? 'WRITE_OFF' : 'NONE', returnValue: accepted ? 100000 : 0 })
      state.ret.totalReturnAmount = state.ret.items[0].returnValue
      return json(exchange ? exchangeResponse() : state.ret)
    }
    if (path === `/api/returns/${id(1)}`) return json(state.ret)
    if (path === `/api/exchanges/${id(6)}`) return json(exchangeResponse())
    return json({ items: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0 })
  })
  await page.goto(`http://agrisage.test/agent/${exchange ? `exchanges/${id(6)}` : `returns/${id(1)}`}`)
  const select = page.getByRole('combobox', { name: exchange ? 'Tình trạng hàng thu hồi dòng 1' : 'Tình trạng hàng trả', exact: true })
  await select.waitFor()
  return { context, page, state, select }
}

try {
  for (const exchange of [false, true]) {
    const f = await fixture(exchange), { page, state, select } = f
    const save = page.getByRole('button', { name: exchange ? 'Lưu kiểm tra' : 'Lưu', exact: true })
    const note = page.getByRole('textbox', { name: exchange ? 'Ghi chú kiểm tra dòng 1' : 'Ghi chú kiểm tra', exact: true })
    await select.selectOption('STORE_FAULT')
    assert.equal(await save.isDisabled(), true)
    await note.fill('Cửa hàng làm hỏng khi giao hàng.')
    assert.equal(await save.isEnabled(), true)
    await Promise.all([page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/inspection')), save.click()])
    await page.waitForFunction(() => document.body.innerText.includes('Lỗi cửa hàng') || document.body.innerText.includes('lỗi cửa hàng'))
    assert.equal(state.posts[0].conditionStatus, 'STORE_FAULT')
    assert.match(state.posts[0].inspectionNote, /Cửa hàng/)
    await select.selectOption('DAMAGED')
    await note.fill('Khách làm hỏng sau khi nhận hàng.')
    await Promise.all([page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/inspection')), save.click()])
    await page.getByText(exchange ? 'Dòng bị từ chối:' : 'Từ chối nhận trả', { exact: false }).first().waitFor()
    assert.equal(state.posts[1].conditionStatus, 'DAMAGED')
    if (!exchange) {
      await select.selectOption('EXPIRED')
      assert.equal(await save.isDisabled(), true)
      await page.getByRole('combobox', { name: 'Trách nhiệm với hàng hết hạn', exact: true }).selectOption('store')
      await note.fill('Đối chiếu hàng thực tế: cửa hàng giao hàng hết hạn.')
      await Promise.all([page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/inspection')), save.click()])
      assert.equal(state.posts[2].conditionStatus, 'EXPIRED')
      assert.equal(state.posts[2].storeResponsible, true)
    }
    await page.screenshot({ path: new URL(exchange ? 'exchange-desktop.png' : 'return-desktop.png', out).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: false })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: new URL(exchange ? 'exchange-mobile.png' : 'return-mobile.png', out).pathname.replace(/^\/([A-Za-z]:)/, '$1'), fullPage: false })
    assert.deepEqual(state.errors, [])
    assert.deepEqual(state.logs, [])
    assert.match(page.url(), /agrisage\.test\/agent\//)
    assert.ok((await page.title()).length > 0)
    console.log(`PASS ${exchange ? 'exchange' : 'return'}: store-fault note required, saved, customer damage refused; desktop/mobile rendered`)
    await f.context.close()
  }
} finally { await browser.close() }
