import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
// Exchange at home (EXCHANGES.md): the store assigns the pickup on the exchange, settles without lot picks (payOS / bank
// transfer with screenshot / cash via the driver), and the driver hands the cash over with the recipient's signature.
// Every /api call is intercepted; nothing reaches a real backend.
const { chromium } = await import(process.env.ATHOME_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.ATHOME_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.ATHOME_BROWSER_CHANNEL || 'msedge' })
const base = process.env.ATHOME_TEST_URL || 'http://127.0.0.1:5191'
const now = '2026-12-02T06:00:00Z'
const member = { storeMemberId: '00000000-0000-4000-8000-000000000099', fullName: 'Tài xế A', phoneNumber: '0909000111' }
const address = { recipientName: 'Nguyễn Văn Hùng', recipientPhone: '0918234567', addressLine: 'Ấp 3', province: 'Cần Thơ', district: null, ward: null }
const bank = { bankName: 'Vietcombank', accountNumber: '0123456789', accountHolder: 'NGUYEN VAN HUNG' }
const OWNER = ['EXCHANGES.READ', 'EXCHANGES.APPROVE', 'EXCHANGES.RECEIVE', 'EXCHANGES.INSPECT', 'EXCHANGES.COMPLETE_INSPECTION', 'EXCHANGES.COMPLETE', 'EXCHANGES.CANCEL', 'RETURNS.APPROVE', 'ORDERS.READ']
const exchange = (over = {}) => ({
  id: 'ex-1', orderId: 'old', orderNumber: 'OD-OLD', status: 'APPROVED', reason: 'Chai bị móp', replacementAmount: 1000000, difference: null,
  replacementOrderId: null, replacementOrderNumber: null, settlementReference: null, createdAt: now, completedAt: null,
  method: 'AT_HOME', refundMethod: 'BANK_TRANSFER', refundBank: bank, replacement: null,
  history: [{ action: 'EXCHANGE_REQUESTED', occurredAt: now, reason: null, actorName: 'Chủ cửa hàng' }],
  originalItems: [{ orderItemId: 'old-item', productName: 'Thuốc A', packagingName: 'Chai' }],
  replacements: [{ id: 'rep-1', storeProductId: 'sp', productPackagingId: 'pk', productName: 'Thuốc A', packagingName: 'Chai', quantity: 1, baseQuantity: 1, unitPrice: 1000000, lineTotal: 1000000 }],
  return: { id: 'ret-1', returnNumber: 'RT-1', customerName: 'Nguyễn Văn Hùng', status: 'APPROVED', totalReturnAmount: 2000000, totalDebtAdjustment: 0, totalRefundAmount: 2000000, refunds: [],
    items: [{ id: 'line-1', orderItemId: 'old-item', returnedBaseQuantity: 2, returnValue: 2000000, conditionStatus: 'RESELLABLE', inspectionNote: null, inventoryDisposition: 'RESTOCK' }],
    collection: { method: 'STAFF_PICKUP', address, assignedTo: null, assignedAt: null, pickups: [] } },
  ...over,
})

async function fixture(start, ex) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'athome.test.token'))
  const state = { ex, posts: [], errors: [] }
  await context.route('**/api/**', async route => {
    const req = route.request(), path = new URL(req.url()).pathname, method = req.method()
    if (!path.startsWith('/api/')) return route.continue()
    const json = (body, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) })
    if (path.includes('/realtime')) return route.abort()
    if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: start.role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: start.role, permissions: start.permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/returns/pickup-staff') return json([member])
    if (path === '/api/files/delivery-proofs') return json({ url: `https://cdn.test/delivery-proofs/${state.posts.length}.png`, storageKey: 'k', sizeBytes: 10 })
    if (path === '/api/exchanges/ex-1' && method === 'GET') return json(state.ex)
    if (path.startsWith('/api/exchanges/ex-1/')) {
      const body = JSON.parse(req.postData() ?? '{}'), action = path.split('/').at(-1)
      state.posts.push({ action, body })
      if (action === 'assign-pickup') state.ex.return.collection.pickups = [{ id: 'p-1', status: 'ASSIGNED', assignedTo: member, scheduledAt: null, note: body.note, pickedUpAt: null, proofImageUrl: null, failedAt: null, failureReason: null, cancelledAt: null, cancelReason: null, createdAt: now }]
      if (action === 'complete') Object.assign(state.ex, { status: 'COMPLETED', replacementOrderId: 'new', replacementOrderNumber: 'OD-NEW', settlementReference: body.settlementReference ?? 'OD-NEW', replacement: { orderId: 'new', orderNumber: 'OD-NEW', orderStatus: state.ex.difference > 0 ? 'PENDING_CONFIRMATION' : 'CONFIRMED', fulfillmentType: 'DELIVERY', remainingToPay: Math.max(0, state.ex.difference) } })
      return json(state.ex)
    }
    if (path === '/api/deliveries/d-1' && method === 'GET') return json(state.delivery)
    if (path === '/api/deliveries/d-1/attempts/a-1/complete') {
      state.posts.push({ action: 'complete-attempt', body: JSON.parse(req.postData()) })
      return json({ ...state.delivery, status: 'DELIVERED', cashRefund: { ...state.delivery.cashRefund, status: 'COMPLETED' } })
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

await check('the store assigns the pickup of an exchange at home and sees the refund bank details', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange())
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByRole('heading', { name: 'Cách đổi hàng: Đổi tại nhà' }).waitFor()
  await page.getByText('0123456789').first().waitFor()
  await page.getByRole('combobox', { name: 'Nhân viên lấy hàng' }).selectOption(member.storeMemberId)
  await page.getByRole('textbox', { name: 'Ghi chú cho nhân viên' }).fill('Gọi trước')
  await page.getByRole('button', { name: 'Phân công lấy hàng' }).click()
  await page.getByText('Các lượt đi lấy hàng').waitFor()
  const assign = state.posts.find(p => p.action === 'assign-pickup')
  assert.equal(assign.body.storeMemberId, member.storeMemberId)
  assert.equal(assign.body.note, 'Gọi trước')
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('a bank transfer refund requires proof and accepts an optional bank reference, and no lots are picked', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange({ status: 'READY_TO_COMPLETE', difference: -1000000, return: { ...exchange().return, status: 'INSPECTED' } }))
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByRole('button', { name: 'Quyết toán và giao hàng mới' }).click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByText('Cần ảnh chuyển khoản trước khi xác nhận. Mã giao dịch không bắt buộc.').waitFor()
  assert.equal(await page.getByText('Xác nhận lô thực tế giao khách').count(), 0)
  const confirm = dialog.getByRole('button', { name: 'Xác nhận' })
  assert.equal(await confirm.isDisabled(), true)
  await dialog.getByLabel('Ảnh chuyển khoản').setInputFiles({ name: 'ck.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
  await dialog.getByText('Đã đính kèm: ck.png').waitFor()
  assert.equal(await confirm.isEnabled(), true, 'Proof is required, settlementReference is optional for bank refunds')
  await dialog.getByLabel('Mã giao dịch chuyển khoản').fill('FT2612020001')
  await confirm.click()
  await page.getByText('Hoàn tất đổi hàng').first().waitFor({ state: 'detached' }).catch(() => {})
  const complete = state.posts.find(p => p.action === 'complete')
  assert.equal(complete.body.confirmedDifference, -1000000)
  assert.equal(complete.body.settlementReference, 'FT2612020001')
  assert.match(complete.body.refundProofUrl, /delivery-proofs/)
  assert.equal(complete.body.lots, undefined)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('a dearer replacement settles without a reference and waits for the payOS payment', async () => {
  const { context, page, state } = await fixture({ role: 'STORE_OWNER', permissions: OWNER }, exchange({ status: 'READY_TO_COMPLETE', difference: 20000, refundMethod: 'CASH_ON_DELIVERY', refundBank: null }))
  await page.goto(`${base}/agent/exchanges/ex-1`)
  await page.getByRole('button', { name: 'Quyết toán và giao hàng mới' }).click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByText(/qua payOS trong đơn thay thế/).waitFor()
  await dialog.getByRole('button', { name: 'Xác nhận' }).click()
  await page.getByText('Chờ khách thanh toán chênh lệch').first().waitFor()
  const complete = state.posts.find(p => p.action === 'complete')
  assert.equal(complete.body.settlementReference, null)
  assert.equal(complete.body.refundProofUrl, null)
  await page.getByRole('button', { name: 'Mở đơn thay thế' }).waitFor()
  assert.deepEqual(state.errors, [])
  await context.close()
})

await check('the driver hands the cash over only with the confirmation and the signature', async () => {
  const { context, page, state } = await fixture({ role: 'DELIVERY_STAFF', permissions: ['DELIVERIES.READ', 'DELIVERY_ATTEMPTS.START', 'DELIVERY_ATTEMPTS.COMPLETE', 'DELIVERY_INCIDENTS.REPORT'] }, exchange())
  state.delivery = {
    id: 'd-1', deliveryNumber: 'DL-1', orderId: 'new', orderNumber: 'OD-NEW', status: 'OUT_FOR_DELIVERY', assignedTo: { storeMemberId: member.storeMemberId, userId: 'u', fullName: member.fullName, phoneNumber: member.phoneNumber },
    deliveryAddress: { ...address, latitude: null, longitude: null }, scheduledAt: null, dispatchedAt: now, completedAt: null, note: null, createdBy: 'owner', createdAt: now,
    cancelledBy: null, cancelledAt: null, cancelReason: null,
    items: [{ id: 'di-1', orderItemId: 'oi', sku: 'A', productName: 'Thuốc A', packagingName: 'Chai', plannedQuantity: 1, plannedBaseQuantity: 1, deliveredBaseQuantity: 0, cancelledBaseQuantity: 0, remainingBaseQuantity: 1, status: 'PENDING',
      allocations: [{ id: 'al-1', inventoryLotId: 'lot', lotNumber: 'LOT', expiryDate: null, allocatedBaseQuantity: 1, deliveredBaseQuantity: 0, releasedBaseQuantity: 0, status: 'ALLOCATED' }] }],
    attempts: [{ id: 'a-1', attemptNumber: 1, status: 'IN_PROGRESS', attemptedBy: { storeMemberId: member.storeMemberId, userId: 'u', fullName: member.fullName, phoneNumber: null }, startedAt: now, completedAt: null, receiverName: null, proofImageUrl: null, failureReasonCode: null, note: null,
      items: [{ allocationId: 'al-1', inventoryLotId: 'lot', lotNumber: 'LOT', attemptedBaseQuantity: 1, deliveredBaseQuantity: 0, failedBaseQuantity: 0 }] }],
    cashRefund: { refundId: 'rf', refundNumber: 'RF-1', amount: 1000000, status: 'PENDING' },
  }
  await page.goto(`${base}/delivery/deliveries/d-1`)
  await page.getByRole('button', { name: /Giao hết/ }).click()
  const modal = page.getByRole('dialog').last()
  await modal.getByText(/Đưa khách 1\.000\.000/).waitFor()
  await modal.getByPlaceholder('Nhập tên người nhận hàng...').fill('Nguyễn Văn Hùng')
  await modal.locator('input[type=file]').first().setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47]) })
  const done = modal.getByRole('button', { name: 'Xác nhận đã giao' })
  assert.equal(await done.isDisabled(), true)
  await modal.getByLabel('Đã đưa đủ tiền cho người nhận').check()
  assert.equal(await done.isDisabled(), true)
  const pad = modal.getByLabel('Khung ký tên người nhận'), box = await pad.boundingBox()
  await page.mouse.move(box.x + 20, box.y + 40); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 90, { steps: 8 }); await page.mouse.up()
  await modal.getByText('Đã ký.').waitFor()
  await done.click()
  await page.waitForTimeout(500)
  const sent = state.posts.find(p => p.action === 'complete-attempt')
  assert.ok(sent, 'the attempt was completed')
  assert.equal(sent.body.cashHandedOver, true)
  assert.match(sent.body.signatureImageUrl, /delivery-proofs/)
  assert.deepEqual(state.errors, [])
  await context.close()
})

await browser.close()
if (failures.length) { console.log(`${failures.length} failed`); process.exit(1) }
console.log('all exchange-at-home checks passed')
