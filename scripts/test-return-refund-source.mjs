import assert from 'node:assert/strict'
import { chromium } from './built-browser.mjs'
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
 for (const role of ['STORE_OWNER', 'SALES_STAFF']) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'refund.test.token'))
  const ret = { id: 'return-1', orderId: 'order-1', returnNumber: 'RT-REFUND', orderNumber: 'OD-REFUND', status: 'PARTIALLY_RESOLVED',
    customerName: 'Khách kiểm thử', requestedAt: '2026-12-07T15:00:00Z', totalReturnAmount: 1500000, totalDebtAdjustment: 1000000,
    totalRefundAmount: 500000, items: [], refunds: [], collection: { method: 'STAFF_PICKUP', pickups: [] } }
  const refund = { id: 'refund-1', refundNumber: 'RF-TEST', refundMethod: 'BANK_TRANSFER', status: 'PENDING', amount: 500000, originalPaymentId: 'payment-1', requestedAt: ret.requestedAt }
  const writes = [], errors = []
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    const json = value => route.fulfill({ json: value })
    if (path === '/api/auth/me') return json({ id: 'actor', fullName: 'Người xử lý hoàn tiền', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, permissions: ['RETURNS.READ', 'REFUNDS.READ', 'REFUNDS.CREATE_RETURN', 'REFUNDS.COMPLETE_RETURN', 'ORDERS.READ'] })
    if (path === '/api/returns/return-1/refund-payments') return json([{ paymentId: 'payment-1', paymentNumber: 'PM-PAYOS', paymentMethod: 'PAYOS', availableAmount: 500000, refundMethod: 'BANK_TRANSFER' }])
    if (path === '/api/returns/return-1/refunds' && request.method() === 'POST') { writes.push(request.postDataJSON()); ret.refunds = [refund]; return json(refund) }
    if (path === '/api/returns/return-1/refunds/refund-1/complete') { writes.push(request.postDataJSON()); refund.status = 'COMPLETED'; ret.status = 'COMPLETED'; return json(refund) }
    if (path === '/api/files/delivery-proofs') return json({ url: 'https://proof.test/bank-transfer.png' })
    if (path === '/api/returns/return-1') return json(ret)
    if (path === '/api/orders/order-1') return json({ id: 'order-1', orderNumber: 'OD-REFUND', items: [] })
    return json({ items: [], totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('http://agrisage.test/agent/returns/return-1')
  await page.getByRole('button', { name: 'Tạo khoản hoàn tiền', exact: true }).click()
  const create = page.getByRole('dialog').last()
  await create.getByLabel('Hoàn cho giao dịch thanh toán gốc', { exact: false }).selectOption('payment-1')
  assert.equal(await create.getByLabel('Hình thức hoàn', { exact: true }).inputValue(), 'BANK_TRANSFER')
  assert.equal(await create.getByLabel('Hình thức hoàn', { exact: true }).isDisabled(), true)
  await create.getByRole('button', { name: 'Tạo khoản hoàn', exact: true }).click()
  await page.getByRole('button', { name: 'Thao tác khoản hoàn refund-1', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Đã hoàn tiền', exact: true }).click()
  const complete = page.getByRole('dialog').last()
  const submit = complete.getByRole('button', { name: 'Đã hoàn tiền', exact: true })
  assert.equal(await submit.isDisabled(), true)
  assert.equal(await complete.getByLabel('Mã giao dịch / số chứng từ', { exact: false }).inputValue(), '')
  assert.equal(await submit.isDisabled(), true)
  await complete.locator('input[type=file]').setInputFiles({ name: 'transfer.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) })
  await complete.getByText('Đã tải lên: transfer.png', { exact: true }).waitFor()
  assert.equal(await submit.isEnabled(), true)
  await submit.click()
  await page.getByText('Đã hoàn tiền', { exact: true }).first().waitFor()
  assert.equal(writes[0].originalPaymentId, 'payment-1')
  assert.equal(writes[0].refundMethod, 'BANK_TRANSFER')
  assert.equal(writes[1].externalReference, null)
  assert.equal(writes[1].proofFileUrl, 'https://proof.test/bank-transfer.png')
  assert.deepEqual(errors, [])
  console.log('PASS payOS return refund binds original payment, fixes bank method, and requires uploaded proof with an optional transfer reference')
  await context.close()
 }
} finally { await browser.close() }
