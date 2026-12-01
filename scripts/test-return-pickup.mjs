import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

// Return pickup by delivery staff (FLOW_4 §6a): on a return's "Nhận hàng" step the store either waits for the customer or
// sends a delivery staff member; staff receive only once the driver has collected the goods. Every /api request is mocked;
// no backend is called. Run against a Vite server (dev or preview) on UI_TEST_URL (default http://127.0.0.1:5175).
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const failures = []
let checks = 0

const drivers = [
  { id: 'd1', fullName: 'Tài xế An', phoneNumber: '0900000001', email: null, role: 'DELIVERY_STAFF', status: 'ACTIVE', memberStatus: 'ACTIVE', employeeCode: null, joinedAt: null, leftAt: null },
  { id: 'd2', fullName: 'Tài xế Bình', phoneNumber: '0900000002', email: null, role: 'DELIVERY_STAFF', status: 'ACTIVE', memberStatus: 'ACTIVE', employeeCode: null, joinedAt: null, leftAt: null },
]
const at = '2026-12-01T03:00:00Z'
const pickup = (status, extra = {}) => ({
  id: `p-${status}`, status, assignedToUserId: 'd1', assignedToName: 'Tài xế An', assignedToPhone: '0900000001',
  contactName: 'Nguyễn Văn Hùng', contactPhone: '0918234567', addressLine: 'Ấp Thới Thuận', ward: 'Xã Thới Lai', district: null,
  province: 'Cần Thơ', scheduledAt: '2026-12-02T02:00:00Z', note: 'Gọi trước', pickedUpAt: null, proofImageUrl: null, failedAt: null,
  failureReason: null, cancelledAt: null, cancelReason: null, createdAt: at, ...extra,
})
const salesReturn = (extra = {}) => ({
  id: 'r1', storeId: 's1', returnNumber: 'RT-20261201-0001', orderId: 'o1', orderNumber: 'OD-20261130-0001', farmerProfileId: 'f1',
  customerName: 'Nguyễn Văn Hùng', status: 'APPROVED', requestedBy: 'u-farmer', requestedAt: at, approvedBy: 'u-owner', approvedAt: at,
  receivedBy: null, receivedAt: null, inspectedBy: null, inspectedAt: null, completedAt: null, cancelledBy: null, cancelledAt: null,
  cancelReason: null, reasonSummary: 'Chai bị móp', note: null, totalReturnAmount: 90000, totalDebtAdjustment: 0, totalRefundAmount: 0,
  items: [], refunds: [], receiveMethod: 'STORE_PICKUP', pickupAddressId: 'a1',
  suggestedPickupContact: { name: 'Nguyễn Văn Hùng', phone: '0918234567', addressLine: 'Ấp Thới Thuận', ward: 'Xã Thới Lai', district: null, province: 'Cần Thơ' },
  pickups: [], ...extra,
})

const OWNER = ['RETURNS.READ', 'RETURNS.RECEIVE', 'RETURNS.CANCEL', 'RETURNS.APPROVE', 'RETURN_PICKUPS.ASSIGN', 'RETURN_PICKUPS.READ', 'STAFF.READ']

async function session({ role = 'STORE_OWNER', permissions = OWNER, ret, width = 1440, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'return-pickup-test'))
  const state = { ret, requests: [] }
  await context.route('**/api/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    const path = url.pathname
    if (path === '/api/realtime/negotiate') return route.abort()
    if (path === '/api/auth/me') return json({ id: 'u-owner', fullName: 'Người kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/staff') return json({ items: drivers, page: 1, pageSize: 100, totalCount: 2, totalPages: 1 })
    if (path === '/api/returns') {
      state.requests.push({ method: 'GET', path, query: Object.fromEntries(url.searchParams) })
      const r = state.ret
      return json({ items: [{ id: r.id, returnNumber: r.returnNumber, orderId: r.orderId, orderNumber: r.orderNumber, farmerProfileId: r.farmerProfileId,
        customerName: r.customerName, status: r.status, totalReturnAmount: r.totalReturnAmount, totalRefundAmount: 0, requestedAt: at,
        receiveMethod: r.receiveMethod, pickupStatus: r.pickups[0]?.status ?? null }], page: 1, pageSize: 20, totalCount: 1, totalPages: 1 })
    }
    if (path.startsWith('/api/returns/r1')) {
      const body = request.postData() ? JSON.parse(request.postData()) : null
      state.requests.push({ method: request.method(), path, body })
      if (request.method() === 'GET') return json(state.ret)
      if (path.endsWith('/pickup') && request.method() === 'POST') {
        state.ret = { ...state.ret, pickups: [pickup('ASSIGNED', { assignedToUserId: body.assignedToUserId, assignedToName: 'Tài xế Bình' })] }
        return json(state.ret)
      }
      if (path.endsWith('/receive-method')) {
        state.ret = { ...state.ret, receiveMethod: body.receiveMethod,
          pickups: state.ret.pickups.map((p) => (p.status === 'ASSIGNED' ? { ...p, status: 'CANCELLED', cancelReason: 'Khách tự mang hàng đến cửa hàng.' } : p)) }
        return json(state.ret)
      }
      if (path.endsWith('/receive')) {
        state.ret = { ...state.ret, status: 'RECEIVED', receivedAt: at }
        return json(state.ret)
      }
    }
    if (path === '/api/orders/o1') return json({ id: 'o1', orderNumber: 'OD-20261130-0001', items: [] })
    return json({ items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => failures.push(error.message))
  page.setDefaultTimeout(12000)
  return { context, page, state }
}

async function check(name, fn) {
  try {
    await fn()
    checks++
    console.log(`PASS ${name}`)
  } catch (error) {
    failures.push(`${name}: ${error.message}`)
    console.log(`FAIL ${name}: ${error.message}`)
  }
}

const receiveButton = (page) => page.getByRole('button', { name: 'Đã nhận hàng trả về' })

{
  const { context, page, state } = await session({ ret: salesReturn() })
  await check('a farmer request waits for a driver: receive is locked until someone collects the goods', async () => {
    await page.goto(base + '/agent/returns/r1')
    const panel = page.getByRole('region', { name: 'Nhận hàng' })
    await panel.waitFor()
    assert.equal(await panel.getByRole('radio', { name: 'Nhân viên giao hàng đến lấy' }).getAttribute('aria-checked'), 'true')
    await panel.getByText('Chưa có nhân viên nào được giao đi lấy hàng.').waitFor()
    assert.equal(await receiveButton(page).isDisabled(), true)
  })
  await check('the assign form is filled from the address the farmer chose and sends the chosen driver', async () => {
    await page.getByRole('button', { name: 'Giao cho nhân viên giao hàng' }).click()
    const dialog = page.getByRole('dialog').last()
    await dialog.waitFor()
    assert.equal(await dialog.getByLabel('Địa chỉ (số nhà, ấp, đường)').inputValue(), 'Ấp Thới Thuận')
    assert.equal(await dialog.getByLabel('Số điện thoại').inputValue(), '0918234567')
    await dialog.getByLabel('Nhân viên giao hàng').selectOption('d2')
    await dialog.getByLabel('Hẹn lấy lúc (không bắt buộc)').fill('2026-12-02T09:30')
    await dialog.getByRole('button', { name: 'Giao việc' }).click()
    await page.getByTestId('open-pickup').getByText('Chờ tài xế lấy hàng').waitFor()
    const sent = state.requests.find((r) => r.method === 'POST' && r.path.endsWith('/pickup'))
    assert.equal(sent.body.assignedToUserId, 'd2')
    assert.equal(sent.body.addressLine, 'Ấp Thới Thuận')
    assert.equal(sent.body.province, 'Cần Thơ')
    assert.ok(sent.body.scheduledAt.endsWith('Z'))
    await page.getByTestId('open-pickup').getByText('Tài xế Bình').waitFor()
    assert.equal(await receiveButton(page).isDisabled(), true)
  })
  await check('switching to the customer bringing the goods calls the driver off and unlocks receive', async () => {
    await page.getByRole('radio', { name: 'Khách mang hàng đến cửa hàng' }).click()
    const dialog = page.getByRole('dialog').last()
    await dialog.getByText('Việc lấy hàng của Tài xế Bình sẽ bị hủy').waitFor()
    await dialog.getByRole('button', { name: 'Đổi' }).click()
    await page.getByText('Các lượt trước').waitFor()
    const sent = state.requests.find((r) => r.path.endsWith('/receive-method'))
    assert.deepEqual(sent.body, { receiveMethod: 'CUSTOMER_DROP_OFF' })
    assert.equal(await receiveButton(page).isDisabled(), false)
  })
  await context.close()
}

{
  const picked = pickup('PICKED_UP', { pickedUpAt: at, proofImageUrl: 'https://storage.test/delivery-proofs/a.jpg' })
  const { context, page, state } = await session({ ret: salesReturn({ pickups: [picked, pickup('FAILED', { id: 'p-old', failedAt: at, failureReason: 'Khách vắng nhà' })] }) })
  await check('once the driver has the goods, staff receive them; the photo and the failed visit are shown', async () => {
    await page.goto(base + '/agent/returns/r1')
    const open = page.getByTestId('open-pickup')
    await open.getByText('Tài xế đã lấy hàng').waitFor()
    assert.equal(await open.getByRole('link', { name: 'Xem ảnh hàng đã lấy' }).getAttribute('href'), picked.proofImageUrl)
    await page.getByText('Khách vắng nhà').waitFor()
    // The driver holds the goods: the way can no longer be switched.
    assert.equal(await page.getByRole('radio', { name: 'Khách mang hàng đến cửa hàng' }).count(), 0)
    await receiveButton(page).click()
    const dialog = page.getByRole('dialog').last()
    await dialog.getByText('Tài xế Tài xế An đã mang hàng về tới cửa hàng').waitFor()
    await dialog.getByRole('button', { name: 'Đã nhận hàng' }).click()
    await page.getByText('Đã ghi nhận hàng trả về').waitFor()
    assert.ok(state.requests.some((r) => r.method === 'POST' && r.path.endsWith('/receive')))
  })
  await context.close()
}

{
  const { context, page, state } = await session({ ret: salesReturn({ pickups: [pickup('ASSIGNED')] }) })
  await check('the list filters by pickup and shows who is waiting for a driver', async () => {
    await page.goto(base + '/agent/returns')
    await page.locator('tbody').getByText('Chờ tài xế lấy hàng').waitFor()
    await page.getByLabel('Lấy hàng', { exact: true }).selectOption('ASSIGNED')
    await page.waitForFunction(() => document.readyState === 'complete')
    for (let i = 0; i < 40 && !state.requests.some((r) => r.query?.pickupStatus === 'ASSIGNED'); i++) await page.waitForTimeout(100)
    assert.ok(state.requests.some((r) => r.query?.pickupStatus === 'ASSIGNED'), 'the list was not asked for pickupStatus=ASSIGNED')
  })
  await context.close()
}

{
  const SALES_NO_ASSIGN = ['RETURNS.READ', 'RETURNS.RECEIVE', 'STAFF.READ']
  const { context, page } = await session({ role: 'SALES_STAFF', permissions: SALES_NO_ASSIGN, ret: salesReturn() })
  await check('without RETURN_PICKUPS.ASSIGN there is no way to send a driver or switch the way', async () => {
    await page.goto(base + '/agent/returns/r1')
    await page.getByRole('region', { name: 'Nhận hàng' }).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Giao cho nhân viên giao hàng' }).count(), 0)
    assert.equal(await page.getByRole('radio').count(), 0)
  })
  await context.close()
}

{
  const { context, page } = await session({ ret: salesReturn({ pickups: [pickup('ASSIGNED')] }), width: 390, height: 844 })
  await check('on a phone (390 px) the pickup panel fits without sideways scroll', async () => {
    await page.goto(base + '/agent/returns/r1')
    await page.getByTestId('open-pickup').waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `page scrolls sideways by ${overflow}px`)
  })
  await context.close()
}

await browser.close()
if (failures.length) {
  console.log(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log(`${checks} return pickup checks passed.`)
