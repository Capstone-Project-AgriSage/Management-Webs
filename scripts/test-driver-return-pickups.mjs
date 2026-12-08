import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from './built-browser.mjs'
// Browser skill is unavailable in this session; use the project's API-intercepted Playwright harness.
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'pickup.test.token'))
  const pickup = { id: 'pickup-1', salesReturnId: 'return-1', returnNumber: 'RT-TEST', orderNumber: 'OD-TEST', status: 'ASSIGNED',
    customerName: 'Khách kiểm thử', contactName: 'Người giao hàng trả', contactPhone: '0901234567', addressLine: 'Ấp 4', province: 'Cần Thơ',
    scheduledAt: null, itemCount: 1, assignedToName: 'Tài xế', note: 'Gọi trước khi đến', kind: 'RETURN', returnStatus: 'APPROVED',
    items: [{ productName: 'Sản phẩm cần thu hồi', sku: 'SKU-TEST', packagingName: 'Chai', returnedBaseQuantity: 2, conversionToBase: 1 }] }
  const writes = [], errors = []
  await context.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const json = body => route.fulfill({ json: body })
    if (path === '/api/auth/me') return json({ id: 'driver', fullName: 'Tài xế', role: 'DELIVERY_STAFF', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role: 'DELIVERY_STAFF', permissions: ['DELIVERIES.READ', 'RETURN_PICKUPS.READ', 'RETURN_PICKUPS.COMPLETE'] })
    if (path === '/api/return-pickups') return json({ items: [pickup], totalCount: 1, totalPages: 1, page: 1, pageSize: 20 })
    if (path === '/api/return-pickups/pickup-1/fail') { writes.push(route.request().postDataJSON()); pickup.status = 'FAILED'; pickup.failureReason = writes.at(-1).reason; return json(pickup) }
    if (path === '/api/files/delivery-proofs') return json({ url: 'https://proof.test/pickup.png' })
    if (path === '/api/return-pickups/pickup-1/picked-up') { writes.push(route.request().postDataJSON()); pickup.status = 'PICKED_UP'; return json(pickup) }
    if (path === '/api/return-pickups/pickup-1') return json(pickup)
    return json({ items: [], totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage()
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('http://agrisage.test/delivery')
  await page.getByRole('link', { name: 'Lấy hàng trả/đổi', exact: true }).click({ timeout: 5000 })
  await page.getByRole('link', { name: 'RT-TEST', exact: true }).click()
  const detail = page.getByRole('dialog')
  await detail.getByText('Sản phẩm cần thu hồi', { exact: true }).waitFor()
  await detail.getByText('Gọi trước khi đến', { exact: true }).waitFor()
  await detail.getByText('0901234567', { exact: true }).waitFor()
  assert.equal(await detail.getByRole('button', { name: 'Xác nhận đã lấy hàng', exact: true }).isDisabled(), true)
  await mkdir('C:/Capstone/output/return-pickups', { recursive: true })
  await page.screenshot({ path: 'C:/Capstone/output/return-pickups/driver-desktop.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: 'C:/Capstone/output/return-pickups/driver-mobile.png' })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await detail.getByLabel('Lý do không lấy được hàng').fill('Khách hẹn lấy lại ngày mai')
  await detail.getByRole('button', { name: 'Báo lấy hàng thất bại', exact: true }).click()
  await detail.getByText('Khách hẹn lấy lại ngày mai', { exact: true }).waitFor()
  assert.deepEqual(writes, [{ reason: 'Khách hẹn lấy lại ngày mai' }])
  await detail.getByRole('button', { name: 'Xác nhận đã lấy hàng', exact: true }).waitFor({ state: 'detached' })
  pickup.status = 'ASSIGNED'; pickup.failureReason = null
  await page.reload()
  await detail.getByLabel('Ảnh lấy hàng', { exact: true }).setInputFiles({ name: 'pickup.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) })
  await detail.getByText('Đã tải ảnh lấy hàng', { exact: true }).waitFor()
  await detail.getByRole('button', { name: 'Xác nhận đã lấy hàng', exact: true }).click()
  await detail.getByRole('button', { name: 'Xác nhận đã lấy hàng', exact: true }).waitFor({ state: 'detached' })
  assert.deepEqual(writes[1], { proofImageUrl: 'https://proof.test/pickup.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true)
  assert.deepEqual(errors, [])
  console.log('PASS driver can find assigned pickups, read goods/contact/notes, must upload proof, and record failure without overflow')
  await context.close()
} finally { await browser.close() }
