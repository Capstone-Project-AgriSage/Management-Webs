import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
// One-trip exchange at home (EXCHANGES.md, 2026-12-07): approval creates the replacement, the driver settles the exchange
// at the door after a video call (all or nothing), money follows the original order's payment, and the store records
// its bank transfer afterwards. Every /api call is intercepted; nothing reaches a real backend.
const { chromium } = await import(process.env.ONETRIP_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.ONETRIP_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.ONETRIP_BROWSER_CHANNEL || 'msedge' })
const base = process.env.ONETRIP_TEST_URL || 'http://127.0.0.1:5191'
const now = '2026-12-08T03:00:00Z'
const member = { storeMemberId: '00000000-0000-4000-8000-000000000099', fullName: 'Tài xế A', phoneNumber: '0909000111' }
const address = { recipientName: 'Nguyễn Văn Hùng', recipientPhone: '0918234567', addressLine: 'Ấp 3', province: 'Cần Thơ', district: null, ward: null }
const bank = { bankName: 'Vietcombank', accountNumber: '0123456789', accountHolder: 'NGUYEN VAN HUNG' }
const OWNER = ['EXCHANGES.READ', 'EXCHANGES.APPROVE', 'EXCHANGES.RECEIVE', 'EXCHANGES.INSPECT', 'EXCHANGES.COMPLETE_INSPECTION', 'EXCHANGES.COMPLETE', 'EXCHANGES.CANCEL', 'RETURNS.APPROVE', 'ORDERS.READ']
const DRIVER = ['DELIVERIES.READ', 'DELIVERY_ATTEMPTS.START', 'DELIVERY_ATTEMPTS.COMPLETE', 'DELIVERY_INCIDENTS.REPORT']
const settlement = (over = {}) => ({ oneTrip: true, originalSettlement: 'ONLINE', paymentDueAt: '2026-12-11T03:00:00Z', doorDecidedByName: null, doorFailureReason: null, doorProofUrl: null, transferDue: 0, cashAtDoor: 0, ...over })
const exchange = (over = {}) => ({
  id: 'ex-1', orderId: 'old', orderNumber: 'OD-OLD', status: 'APPROVED', reason: 'Cần thuốc khác', replacementAmount: 1200000, difference: 200000,
  replacementOrderId: 'new', replacementOrderNumber: 'OD-NEW', settlementReference: null, createdAt: now, completedAt: null,
  method: 'AT_HOME', refundMethod: 'BANK_TRANSFER', refundBank: bank,
  replacement: { orderId: 'new', orderNumber: 'OD-NEW', orderStatus: 'PENDING_CONFIRMATION', fulfillmentType: 'DELIVERY', remainingToPay: 200000 },
  settlement: settlement(),
  history: [{ action: 'EXCHANGE_REQUESTED', occurredAt: now, reason: null, actorName: 'Nông dân' }],
  originalItems: [{ orderItemId: 'old-item', productName: 'Thuốc A', packagingName: 'Chai' }],
  replacements: [{ id: 'rep-1', storeProductId: 'sp', productPackagingId: 'pk', productName: 'Thuốc B', packagingName: 'Chai', quantity: 1, baseQuantity: 1, unitPrice: 1200000, lineTotal: 1200000 }],
  return: { id: 'ret-1', returnNumber: 'RT-1', customerName: 'Nguyễn Văn Hùng', status: 'APPROVED', totalReturnAmount: 1000000, totalDebtAdjustment: 0, totalRefundAmount: 0, refunds: [],
    items: [{ id: 'line-1', orderItemId: 'old-item', returnedBaseQuantity: 1, returnValue: 1000000, conditionStatus: 'PENDING_INSPECTION', inspectionNote: null, inventoryDisposition: 'NONE' }],
    collection: { method: 'STAFF_PICKUP', address, assignedTo: null, assignedAt: null, pickups: [] } },
  ...over,
})
const delivery = () => ({
  id: 'd-1', deliveryNumber: 'DL-1', orderId: 'new', orderNumber: 'OD-NEW', status: 'OUT_FOR_DELIVERY', assignedTo: { storeMemberId: member.storeMemberId, userId: 'u', fullName: member.fullName, phoneNumber: member.phoneNumber },
  deliveryAddress: { ...address, latitude: null, longitude: null }, scheduledAt: null, dispatchedAt: now, completedAt: null, note: null, createdBy: 'owner', createdAt: now,
  cancelledBy: null, cancelledAt: null, cancelReason: null, cashRefund: null,
  items: [{ id: 'di-1', orderItemId: 'oi', sku: 'B', productName: 'Thuốc B', packagingName: 'Chai', plannedQuantity: 1, plannedBaseQuantity: 1, deliveredBaseQuantity: 0, cancelledBaseQuantity: 0, remainingBaseQuantity: 1, status: 'PENDING',
    allocations: [{ id: 'al-1', inventoryLotId: 'lot', lotNumber: 'LOT', expiryDate: null, allocatedBaseQuantity: 1, deliveredBaseQuantity: 0, releasedBaseQuantity: 0, status: 'ALLOCATED' }] }],
  attempts: [{ id: 'a-1', attemptNumber: 1, status: 'IN_PROGRESS', attemptedBy: { storeMemberId: member.storeMemberId, userId: 'u', fullName: member.fullName, phoneNumber: null }, startedAt: now, completedAt: null, receiverName: null, proofImageUrl: null, failureReasonCode: null, note: null,
    items: [{ allocationId: 'al-1', inventoryLotId: 'lot', lotNumber: 'LOT', attemptedBaseQuantity: 1, deliveredBaseQuantity: 0, failedBaseQuantity: 0 }] }],
  exchange: { exchangeId: 'ex-1', returnNumber: 'RT-1', oldItems: [{ productName: 'Thuốc A', packagingName: 'Chai', quantity: 1 }], cashAtDoor: 150000,
    deciders: [{ userId: 'u-owner', fullName: 'Chủ Cửa Hàng', role: 'STORE_OWNER' }, { userId: 'u-sales', fullName: 'Nhân Viên Bán', role: 'SALES_STAFF' }] },
})

async function fixture(start, ex, over = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'onetrip.test.token'))
  const state = { ex, delivery: delivery(), posts: [], errors: [] }
  await context.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method()
    if (!path.startsWith('/api/')) return route.continue()
    const json = (body, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) })
    if (path.includes('/realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: start.role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: start.role, permissions: start.permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/files/delivery-proofs') return json({ url: `https://cdn.test/delivery-proofs/${state.posts.length}.png`, storageKey: 'k', sizeBytes: 10 })
    if (path === '/api/exchanges/ex-1' && method === 'GET') return json(state.ex)
    if (path.startsWith('/api/exchanges/ex-1/')) {
      const body = JSON.parse(req.postData() ?? '{}'), action = path.split('/').at(-1)
      state.posts.push({ action, body })
      if (over[action]) return over[action](json)
      if (action === 'complete-refund') state.ex.settlement = { ...state.ex.settlement, transferDue: 0 }
      return json(state.ex)
    }
    if (path === '/api/deliveries/d-1' && method === 'GET') return json(state.delivery)
    if (path === '/api/deliveries/d-1/attempts/a-1/complete') {
      const body = JSON.parse(req.postData())
      state.posts.push({ action: 'complete-attempt', body })
      return json({ ...state.delivery, status: body.failureReasonCode === 'EXCHANGE_REFUSED' ? 'CANCELLED' : 'DELIVERED', attempts: [{ ...state.delivery.attempts[0], status: 'COMPLETED' }] })
    }
    return json({ items: [], page: 1, pageSize: 20, totalPages: 1, totalCount: 0 })
  })
  const page = await context.newPage()
  page.on('pageerror', e => state.errors.push(e.message))
  return { context, page, state }
}

const failures = []
async function check(name, run) {
  try { await run(); console.log(`ok - ${name}`) } catch (e) { failures.push(name); console.log(`not ok - ${name}\n  ${e.message}`) }
}
const png = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) }

await check('an approved one-trip exchange waits for payment: due date, no pickup, only cancel', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange())
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByText('Chờ khách thanh toán chênh lệch').first().waitFor()
  await page.getByTestId('one-trip-due').waitFor()
  assert.match(await page.getByTestId('one-trip-money').innerText(), /Đã trả qua payOS/)
  await page.getByTestId('one-trip-order').waitFor()
  assert.equal(await page.getByRole('heading', { name: /Cách đổi hàng/ }).count(), 0, 'no pickup panel')
  assert.equal(await page.getByRole('button', { name: 'Xác nhận đã thu hồi' }).count(), 0)
  await page.getByRole('button', { name: 'Hủy yêu cầu' }).waitFor()
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('a credit original never waits for payOS: the difference goes on the debt at the door', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange({
    replacement: { orderId: 'new', orderNumber: 'OD-NEW', orderStatus: 'CONFIRMED', fulfillmentType: 'DELIVERY', remainingToPay: 200000 },
    settlement: settlement({ originalSettlement: 'CREDIT', paymentDueAt: null }) }))
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByText('Chờ giao đổi tại nhà').first().waitFor()
  assert.equal(await page.getByText('Chờ khách thanh toán chênh lệch').count(), 0)
  assert.equal(await page.getByTestId('one-trip-due').count(), 0)
  const order = await page.getByTestId('one-trip-order').innerText()
  assert.doesNotMatch(order, /payOS/)
  assert.match(order, /cộng vào nợ khi đổi xong/)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('the credit limit refusal is shown in Vietnamese', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER },
    exchange({ status: 'REQUESTED', replacement: null, settlement: settlement({ originalSettlement: 'CREDIT', paymentDueAt: null }) }),
    { approve: json => json({ title: 'Business rule', status: 422, detail: 'The difference 200000 added to debt exceeds the available credit 50000; the exchange is refused.', errors: { credit: ['INSUFFICIENT_CREDIT'] } }, 422) })
  await page.goto(`${base}/agent/exchanges/ex-1`)
  assert.match(await page.getByTestId('one-trip-money').innerText(), /Mua ghi nợ/)
  await page.getByRole('button', { name: 'Duyệt yêu cầu' }).click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByText(/hạn mức tín dụng/).waitFor()
  await dialog.getByRole('button', { name: 'Xác nhận' }).click()
  await page.getByText(/vượt hạn mức còn lại 50\.000/).waitFor()
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('a completed exchange with a transfer due records the screenshot and the reference', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange({
    status: 'COMPLETED', difference: -300000, completedAt: now,
    replacement: { orderId: 'new', orderNumber: 'OD-NEW', orderStatus: 'COMPLETED', fulfillmentType: 'DELIVERY', remainingToPay: 0 },
    settlement: settlement({ paymentDueAt: null, doorDecidedByName: 'Chủ Cửa Hàng', transferDue: 300000 }),
  }))
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByTestId('door-result').waitFor()
  await page.getByTestId('transfer-due').waitFor()
  await page.getByRole('button', { name: 'Ghi nhận chuyển khoản hoàn' }).click()
  const dialog = page.getByRole('dialog').last()
  const confirm = dialog.getByRole('button', { name: 'Xác nhận đã hoàn tiền' })
  assert.equal(await confirm.isDisabled(), true)
  await dialog.getByRole('button', { name: /Nhấn để tải ảnh/ }).waitFor()
  await dialog.getByLabel('Ảnh chuyển khoản').setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('pdf') })
  await dialog.getByRole('alert').filter({ hasText: 'tối đa 5 MB' }).waitFor()
  assert.equal(await confirm.isDisabled(), true)
  await dialog.getByLabel('Ảnh chuyển khoản').setInputFiles(png)
  await dialog.getByText('Đã đính kèm: p.png').waitFor()
  assert.equal(await dialog.getByLabel('Mã giao dịch chuyển khoản').inputValue(), '')
  assert.equal(await confirm.isEnabled(), true)
  if (process.env.REFUND_SCREENSHOT_DIR) await page.screenshot({ path: process.env.REFUND_SCREENSHOT_DIR + '/refund-transfer-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true)
  if (process.env.REFUND_SCREENSHOT_DIR) await page.screenshot({ path: process.env.REFUND_SCREENSHOT_DIR + '/refund-transfer-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 900 })
  await confirm.click()
  await page.getByTestId('transfer-due').waitFor({ state: 'detached' })
  const sent = state.posts.find(p => p.action === 'complete-refund')
  assert.equal(sent.body.settlementReference, '')
  assert.match(sent.body.refundProofUrl, /delivery-proofs/)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('a refused exchange shows who decided and why', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange({
    status: 'REJECTED', settlement: settlement({ doorDecidedByName: 'Nhân Viên Bán', doorFailureReason: 'Bao đã mở', doorProofUrl: 'https://cdn.test/old.png' }),
  }))
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByText('Không đổi được tại nhà').first().waitFor()
  const door = await page.getByTestId('door-result').innerText()
  assert.match(door, /Nhân Viên Bán/)
  assert.match(door, /Bao đã mở/)
  assert.equal(await page.getByRole('button', { name: 'Hủy yêu cầu' }).count(), 0)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('the driver records "not exchanged" with who decided, why and a photo', async () => {
  const { context, page, state } = await fixture({ role: 'DELIVERY_STAFF', permissions: DRIVER }, exchange())
  await page.goto(`${base}/delivery/deliveries/d-1`)
  await page.getByTestId('exchange-card').waitFor()
  assert.equal(await page.getByRole('button', { name: /Một phần/ }).count(), 0)
  await page.getByRole('button', { name: /Không đổi hàng/ }).click()
  const modal = page.getByRole('dialog').last()
  const done = modal.getByRole('button', { name: 'Ghi nhận không đổi hàng' })
  assert.equal(await done.isDisabled(), true)
  await modal.getByLabel('Người kiểm tra qua video').selectOption('u-owner')
  await modal.locator('textarea').fill('Bao đã mở')
  assert.equal(await done.isDisabled(), true, 'the photo is still missing')
  await modal.locator('input[type=file]').first().setInputFiles(png)
  await done.click()
  await page.waitForTimeout(500)
  const sent = state.posts.find(p => p.action === 'complete-attempt')
  assert.ok(sent, 'the attempt was completed')
  assert.equal(sent.body.failureReasonCode, 'EXCHANGE_REFUSED')
  assert.equal(sent.body.exchangeDecidedBy, 'u-owner')
  assert.deepEqual(sent.body.items, [])
  assert.equal(sent.body.note, 'Bao đã mở')
  assert.match(sent.body.proofImageUrl, /delivery-proofs/)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('the driver records "exchange done" with who decided and the cash with a signature', async () => {
  const { context, page, state } = await fixture({ role: 'DELIVERY_STAFF', permissions: DRIVER }, exchange())
  await page.goto(`${base}/delivery/deliveries/d-1`)
  await page.getByRole('button', { name: /Đã đổi hàng/ }).click()
  const modal = page.getByRole('dialog').last()
  await modal.getByText(/Đưa khách 150\.000/).waitFor()
  await modal.getByPlaceholder('Nhập tên người nhận hàng...').fill('Nguyễn Văn Hùng')
  await modal.locator('input[type=file]').first().setInputFiles(png)
  await modal.getByLabel('Đã đưa đủ tiền cho người nhận').check()
  const pad = modal.getByLabel('Khung ký tên người nhận'), box = await pad.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 90, { steps: 8 }); await page.mouse.up()
  await modal.getByText('Đã ký.').waitFor()
  const done = modal.getByRole('button', { name: 'Xác nhận đã đổi hàng' })
  assert.equal(await done.isDisabled(), true, 'who decided is still missing')
  await modal.getByLabel('Người kiểm tra qua video').selectOption('u-sales')
  await done.click()
  await page.waitForTimeout(500)
  const sent = state.posts.find(p => p.action === 'complete-attempt')
  assert.ok(sent, 'the attempt was completed')
  assert.equal(sent.body.exchangeDecidedBy, 'u-sales')
  assert.equal(sent.body.cashHandedOver, true)
  assert.equal(sent.body.items.length, 1)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await browser.close()
if (failures.length) { console.log(`${failures.length} failed`); process.exit(1) }
console.log('all one-trip exchange checks passed')
