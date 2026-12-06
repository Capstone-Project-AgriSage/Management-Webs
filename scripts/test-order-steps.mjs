import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

// Order detail, steps walked in order (FE_GUIDE_FLOW_1 M5, 2026-11-30): a step bar and ONE main button, the next step;
// "Sẵn sàng giao" or a hand-over button never shows before its turn; a delivery appointment cannot be in the past.
// Every /api request is mocked; no backend is called.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const failures = []
const permissions = ['ORDERS.READ', 'ORDERS.CONFIRM', 'ORDERS.START_PREPARING', 'ORDERS.MARK_READY', 'ORDERS.PICKUP', 'ORDERS.CANCEL',
  'ORDERS.UPDATE', 'ORDERS.CANCEL_REMAINING', 'DELIVERIES.CREATE', 'DELIVERIES.READ', 'PAYMENTS.RECEIVE_CASH', 'PAYMENTS.READ']
const time = '2026-11-30T03:00:00Z'
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })

const order = (id, status, extra = {}) => ({
  id, orderNumber: `OD-${id}`, source: 'COUNTER', customerType: 'REGISTERED', farmerProfileId: 'farmer-1',
  customerName: 'Nguyễn Văn An', customerPhone: '0901234567', customerGroupId: null, priceListId: 'price-1',
  settlementType: 'FULL_PAYMENT', creditTermDays: null, fulfillmentType: 'DELIVERY', deliveryAddress: null, status,
  subtotalAmount: 200000, totalAmount: 200000, note: null, createdBy: 'staff-1', createdAt: time, completedAt: null, version: 1,
  originSeason: null, expectedDueDate: null,
  items: [{ id: `item-${id}`, storeProductId: 'sp-1', productPackagingId: 'pack-1', sku: 'NPK', productName: 'Phân NPK',
    packagingName: 'Bao 25 kg', quantity: 4, conversionToBase: 25, baseQuantity: 100, suggestedUnitPrice: 50000,
    unitPrice: 50000, lineTotalAmount: 200000, priceOverridden: false, overrideReason: null, overriddenBy: null,
    fulfilledBaseQuantity: 0, cancelledBaseQuantity: 0, remainingBaseQuantity: 100, status: 'PENDING' }],
  ...extra,
})

async function session(orders, { paid = {}, deliveries = {}, viewport = { width: 1440, height: 1000 } } = {}) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'order-steps-test'))
  const state = { orders: structuredClone(orders), paid, deliveries, requests: [] }
  await context.route('**/api/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const method = req.method()
    if (path === '/api/realtime/negotiate') return route.abort()
    const body = req.postData() ? JSON.parse(req.postData()) : null
    state.requests.push({ path, method, body })
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (path === '/api/auth/me') return json({ id: 'staff-1', fullName: 'Chủ cửa hàng kiểm thử', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/me/notifications') return json(paged([]))
    if (path === '/api/orders') return json(paged(state.orders.map(o => ({ ...o, items: [] }))))
    const step = path.match(/^\/api\/orders\/([^/]+)\/(start-preparing|mark-ready)$/)
    if (step && method === 'POST') {
      const o = state.orders.find(x => x.id === step[1])
      o.status = step[2] === 'start-preparing' ? 'PREPARING' : 'READY_FOR_FULFILLMENT'
      return json(o)
    }
    const listed = path.match(/^\/api\/orders\/([^/]+)\/deliveries$/)
    if (listed) return json((state.deliveries[listed[1]] ?? []).map(d => ({ ...d, items: undefined })))
    const detail = path.match(/^\/api\/deliveries\/([^/]+)$/)
    if (detail && method === 'GET') return json(Object.values(state.deliveries).flat().find(d => d.id === detail[1]))
    if (path === '/api/deliveries' && method === 'POST') {
      if (body.scheduledAt && new Date(body.scheduledAt).getTime() < Date.now() - 5 * 60000) {
        return json({ title: 'One or more validation errors occurred.', status: 400, errors: { scheduledAt: ['The delivery appointment cannot be in the past.'] } }, 400)
      }
      return json({ id: 'dl-new', deliveryNumber: 'DL-NEW', status: 'DRAFT', items: [] }, 201)
    }
    const one = path.match(/^\/api\/orders\/([^/]+)(\/payments)?$/)
    if (one) {
      const o = state.orders.find(x => x.id === one[1])
      if (!o) return json({ title: 'Not found' }, 404)
      if (!one[2]) return json(o)
      const paidAmount = state.paid[o.id] ?? 0
      return json({ orderId: o.id, orderTotal: o.totalAmount, paidAmount, availablePrepayment: paidAmount, consumedPrepayment: 0,
        remainingToPay: Math.max(0, o.totalAmount - paidAmount), payments: [], refunds: [] })
    }
    failures.push(`Unexpected request: ${method} ${path}`)
    return json({ title: 'Unexpected test request' }, 500)
  })
  const page = await context.newPage()
  page.on('pageerror', error => failures.push(error.message))
  page.setDefaultTimeout(10000)
  return { context, page, state }
}

async function check(name, fn) {
  try { await fn(); console.log(`ok  ${name}`) } catch (error) { failures.push(`${name}: ${error.message}`); console.log(`FAIL ${name}: ${error.message}`) }
}

const dialog = page => page.getByRole('dialog', { name: 'Chi tiết đơn hàng' })
const open = async (page, id) => {
  await page.goto(`${base}/agent/orders?open=${id}`)
  await dialog(page).getByTestId('order-steps').waitFor()
}
const primary = page => dialog(page).getByTestId('order-primary-action')
const current = page => dialog(page).locator('[aria-current="step"]').textContent()
const absent = async (page, name) => assert.equal(await dialog(page).getByRole('button', { name, exact: true }).count(), 0, `"${name}" shows before its turn`)
const pad = n => String(n).padStart(2, '0')
const dayText = offset => { const d = new Date(Date.now() + offset * 86400000); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` }

{
  const { context, page } = await session([order('1', 'PENDING_CONFIRMATION')])
  await check('an unpaid order paid in full starts with "Thanh toán": the only main button takes the cash', async () => {
    await open(page, '1')
    assert.match(await current(page), /Thanh toán/)
    assert.equal(await primary(page).count(), 1)
    assert.match(await primary(page).textContent(), /Thu tiền tại quầy/)
    await absent(page, 'Xác nhận đơn')
    await dialog(page).getByText('Bước tiếp theo: thu đủ tiền, rồi xác nhận đơn.').waitFor()
  })
  await context.close()
}

{
  const { context, page } = await session([order('2', 'PENDING_CONFIRMATION')], { paid: { '2': 200000 } })
  await check('once paid, the next step is "Xác nhận đơn" and "Thanh toán" is ticked', async () => {
    await open(page, '2')
    assert.match(await current(page), /Xác nhận/)
    assert.equal(await dialog(page).locator('[data-state="done"]').count(), 1)
    assert.match(await primary(page).textContent(), /Xác nhận đơn/)
    await absent(page, 'Thu tiền tại quầy')
  })
  await context.close()
}

{
  const { context, page } = await session([order('3', 'PENDING_CONFIRMATION', { settlementType: 'CREDIT' })])
  await check('a credit order has no payment step and can take an optional prepayment', async () => {
    await open(page, '3')
    assert.equal(await dialog(page).getByTestId('order-steps').getByText('Thanh toán').count(), 0)
    assert.match(await primary(page).textContent(), /Xác nhận đơn/)
    await dialog(page).getByRole('button', { name: 'Thu tiền trả trước' }).waitFor()
  })
  await context.close()
}

{
  const { context, page, state } = await session([order('4', 'CONFIRMED')], { paid: { '4': 200000 } })
  await check('a confirmed order walks "Bắt đầu chuẩn bị" → "Sẵn sàng giao" → "Lập phiếu giao hàng", one at a time', async () => {
    await open(page, '4')
    assert.match(await current(page), /Chuẩn bị/)
    assert.match(await primary(page).textContent(), /Bắt đầu chuẩn bị/)
    await absent(page, 'Sẵn sàng giao')
    await absent(page, 'Lập phiếu giao hàng')
    await primary(page).click()
    await dialog(page).getByRole('button', { name: 'Sẵn sàng giao' }).waitFor()
    assert.match(await current(page), /Sẵn sàng/)
    await absent(page, 'Bắt đầu chuẩn bị')
    await absent(page, 'Lập phiếu giao hàng')
    await primary(page).click()
    await dialog(page).getByRole('button', { name: 'Lập phiếu giao hàng' }).waitFor()
    assert.match(await current(page), /Giao hàng/)
    const steps = state.requests.filter(r => r.method === 'POST').map(r => r.path)
    assert.deepEqual(steps, ['/api/orders/4/start-preparing', '/api/orders/4/mark-ready'])
  })
  await context.close()
}

{
  const { context, page, state } = await session([order('5', 'READY_FOR_FULFILLMENT')], { paid: { '5': 200000 } })
  await check('a past day offers no time and cannot be sent; a day without a time asks for one', async () => {
    await open(page, '5')
    await primary(page).click()
    const form = page.getByRole('dialog').filter({ hasText: 'Lập phiếu giao hàng #OD-5' })
    await form.getByLabel('Hẹn giao lúc', { exact: true }).fill(dayText(-1))
    await form.getByTestId('schedule-error').getByText('Chọn giờ hẹn').waitFor()
    assert.equal(await form.getByRole('button', { name: 'Lập phiếu giao' }).isDisabled(), true)
    const hours = form.getByLabel('Hẹn giao lúc (giờ)')
    assert.equal(await hours.locator('option:not([value=""]):not([disabled])').count(), 0, 'no hour of a past day can be picked')
    assert.equal(await form.getByLabel('Hẹn giao lúc (phút)').isDisabled(), true, 'minutes wait for an hour')
    assert.equal(state.requests.some(r => r.path === '/api/deliveries' && r.method === 'POST'), false)
  })
  await context.close()
}

{
  const { context, page, state } = await session([order('10', 'READY_FOR_FULFILLMENT')], { paid: { '10': 200000 } })
  await check('"Hôm nay" / "Ngày mai" pick only the day; hour 07–19 and minute 00/15/30/45 come from lists', async () => {
    await open(page, '10')
    await primary(page).click()
    const form = page.getByRole('dialog').filter({ hasText: 'Lập phiếu giao hàng #OD-10' })
    const day = form.getByLabel('Hẹn giao lúc', { exact: true })
    const hours = form.getByLabel('Hẹn giao lúc (giờ)')
    const minutes = form.getByLabel('Hẹn giao lúc (phút)')
    const submit = form.getByRole('button', { name: 'Lập phiếu giao' })

    await form.getByRole('button', { name: 'Ngày mai' }).click()
    assert.equal(await day.inputValue(), dayText(1))
    assert.equal(await form.getByRole('button', { name: 'Ngày mai' }).getAttribute('aria-pressed'), 'true')
    assert.equal(await hours.inputValue(), '', 'no time is filled in for the user')
    await form.getByTestId('schedule-error').getByText('Chọn giờ hẹn').waitFor()
    assert.equal(await submit.isDisabled(), true)
    assert.deepEqual(await hours.locator('option:not([value=""])').evaluateAll(o => o.map(x => x.value)),
      ['07', '08', '09', '10', '11', '12', '13', '14', '15', '16', '17', '18', '19'])
    assert.deepEqual(await hours.locator('option[value="09"], option[value="14"], option[value="19"]').allTextContents(), ['09 sáng', '14 chiều', '19 tối'])

    await hours.selectOption('14')
    assert.equal(await minutes.inputValue(), '00', 'an hour starts on the full hour')
    assert.deepEqual(await minutes.locator('option').evaluateAll(o => o.map(x => x.value)), ['00', '15', '30', '45'])
    await minutes.selectOption('30')
    assert.equal(await form.getByTestId('schedule-error').count(), 0)
    await hours.selectOption('19')
    assert.equal(await minutes.inputValue(), '00', '19:00 is the last slot')
    assert.deepEqual(await minutes.locator('option:not([disabled])').evaluateAll(o => o.map(x => x.value)), ['00'])
    await hours.selectOption('14')
    await minutes.selectOption('30')

    // Today: only the times still ahead can be picked.
    const now = new Date()
    const ahead = h => [0, 15, 30, 45].some(m => (h < 19 || m === 0) && new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m) > now)
    const openHours = Array.from({ length: 13 }, (_, i) => 7 + i).filter(ahead).map(h => String(h).padStart(2, '0'))
    if (openHours.length) {
      await form.getByRole('button', { name: 'Hôm nay' }).click()
      assert.equal(await day.inputValue(), dayText(0))
      assert.deepEqual(await hours.locator('option:not([value=""]):not([disabled])').evaluateAll(o => o.map(x => x.value)), openHours)
    } else {
      assert.equal(await form.getByRole('button', { name: 'Hôm nay' }).isDisabled(), true, 'after 19:00 today has no slot left')
    }

    await form.getByRole('button', { name: 'Ngày mai' }).click()
    if (await hours.inputValue() === '') await hours.selectOption('14')
    await minutes.selectOption('30')
    await submit.click()
    await page.getByText('Đã lập phiếu giao DL-NEW', { exact: false }).waitFor()
    const sent = state.requests.find(r => r.path === '/api/deliveries' && r.method === 'POST')
    const tomorrow = new Date(Date.now() + 86400000)
    tomorrow.setHours(14, 30, 0, 0)
    assert.equal(sent.body.scheduledAt, tomorrow.toISOString())
  })
  await context.close()
}

{
  const planned = { id: 'dl-1', deliveryNumber: 'DL-1', status: 'ASSIGNED', orderId: '6', assignedTo: { userId: 'driver-1', fullName: 'Tài xế A' },
    scheduledAt: null, items: [{ orderItemId: 'item-6', plannedBaseQuantity: 100, remainingBaseQuantity: 100 }] }
  const { context, page } = await session([order('6', 'READY_FOR_FULFILLMENT')], { paid: { '6': 200000 }, deliveries: { '6': [planned] } })
  await check('when every pack is already on a delivery note, there is no main button, only where to follow it', async () => {
    await open(page, '6')
    await dialog(page).getByText('Đã lập phiếu cho toàn bộ hàng, theo dõi ở các phiếu giao bên dưới.').waitFor()
    assert.equal(await primary(page).count(), 0)
  })
  await context.close()
}

{
  const { context, page } = await session([order('7', 'READY_FOR_FULFILLMENT', { fulfillmentType: 'PICKUP' })], { paid: { '7': 200000 } })
  await check('a pickup order ready for the customer offers "Giao hàng tại quầy"', async () => {
    await open(page, '7')
    assert.match(await current(page), /Nhận tại quầy/)
    assert.match(await primary(page).textContent(), /Giao hàng tại quầy/)
  })
  await context.close()
}

{
  const { context, page } = await session([order('8', 'CANCELLED')])
  await check('a cancelled order shows no step to do', async () => {
    await open(page, '8')
    await dialog(page).getByText('Đơn đã hủy, không còn bước nào.').waitFor()
    assert.equal(await primary(page).count(), 0)
    assert.equal(await dialog(page).locator('[aria-current="step"]').count(), 0)
  })
  await context.close()
}

{
  const { context, page } = await session([order('9', 'CONFIRMED')], { paid: { '9': 200000 }, viewport: { width: 390, height: 844 } })
  await check('the step bar fits a phone screen without scrolling sideways', async () => {
    await open(page, '9')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `page scrolls sideways by ${overflow}px`)
    const bar = await dialog(page).getByTestId('order-steps').evaluate(el => el.scrollWidth - el.clientWidth)
    assert.ok(bar <= 1, `step bar overflows by ${bar}px`)
  })
  await context.close()
}

await browser.close()
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log('\nAll order step checks passed.')
