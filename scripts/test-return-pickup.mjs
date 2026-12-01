import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.RETURNS_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.RETURNS_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.RETURNS_BROWSER_CHANNEL || 'msedge' })
const base = process.env.RETURNS_TEST_URL || 'http://127.0.0.1:5177'
const id = '00000000-0000-4000-8000-000000000001'
const member = { storeMemberId: '00000000-0000-4000-8000-000000000099', fullName: 'Nhân viên Lấy Hàng', phoneNumber: '0909000111' }
const ret = { id, orderId: id, orderNumber: 'DH-01', returnNumber: 'RT-01', status: 'APPROVED', requestedAt: '2026-12-01T03:00:00Z', approvedAt: '2026-12-01T04:00:00Z', totalReturnAmount: 10000, totalRefundAmount: 0, totalDebtAdjustment: 0, reasonSummary: 'Lỗi chất lượng', items: [], refunds: [], collection: { method: 'STAFF_PICKUP', address: { recipientName: 'Nông dân', recipientPhone: '0900000000', addressLine: 'Ấp 1', province: 'Cần Thơ', district: null, ward: null }, assignedTo: null, assignedAt: null } }
async function fixture({ role = 'STORE_OWNER', status = 'APPROVED', failStaff = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'pickup.test.token'))
  const state = { ret: structuredClone({ ...ret, status }), writes: [], staffReads: 0, failStaff, errors: [] }
  await context.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (path === '/api/auth/me') return json({ id, fullName: 'Kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, permissions: role === 'STORE_OWNER' ? ['RETURNS.READ', 'RETURNS.APPROVE', 'RETURNS.RECEIVE', 'ORDERS.READ'] : ['RETURNS.READ', 'ORDERS.READ'] })
    if (path === '/api/returns/pickup-staff') { state.staffReads++; return state.failStaff ? json({ detail: 'Lỗi tải người lấy' }, 500) : json([member]) }
    if (path.endsWith('/assign-pickup')) { state.writes.push(req.postDataJSON()); state.ret.collection.assignedTo = member; state.ret.collection.assignedAt = '2026-12-01T05:00:00Z'; return json(state.ret) }
    if (path === `/api/returns/${id}`) return json(state.ret)
    if (path.endsWith('/returnable')) return json({ items: [] })
    if (path === `/api/orders/${id}`) return json({ id, items: [] })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    return json({ items: [], totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage(); page.on('pageerror', e => state.errors.push(e.message))
  await page.goto(`${base}/${role === 'STORE_OWNER' ? 'agent' : 'sales'}/returns/${id}`)
  await page.getByRole('heading', { name: 'Địa chỉ lấy hàng trả', exact: true }).waitFor()
  return { page, state, context }
}
try {
  const f = await fixture(), region = f.page.getByRole('region', { name: 'Lấy hàng trả', exact: true })
  await region.getByText('Ấp 1, Cần Thơ', { exact: true }).waitFor()
  await region.getByRole('combobox', { name: 'Nhân viên lấy hàng', exact: true }).click()
  await f.page.locator('div[role=option]').filter({ hasText: 'Nhân viên Lấy Hàng' }).click()
  await region.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).click()
  await region.getByRole('link', { name: '0909000111', exact: true }).waitFor()
  assert.deepEqual(f.state.writes, [{ storeMemberId: member.storeMemberId }])
  assert.deepEqual(f.state.errors, [])
  console.log('PASS approved pickup shows address and assigns the correct store member')
  await f.context.close()
  const readOnly = await fixture({ role: 'SALES_STAFF' })
  assert.equal(await readOnly.page.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).count(), 0)
  assert.equal(readOnly.state.staffReads, 0)
  console.log('PASS read-only staff cannot load or assign pickup staff')
  await readOnly.context.close()
  const requested = await fixture({ status: 'REQUESTED' })
  assert.equal(await requested.page.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).count(), 0)
  assert.equal(requested.state.staffReads, 0)
  console.log('PASS pickup assignment stays unavailable before approval')
  await requested.context.close()
  const failed = await fixture({ failStaff: true })
  await failed.page.getByRole('alert').filter({ hasText: 'Lỗi tải người lấy' }).waitFor()
  failed.state.failStaff = false
  await failed.page.getByRole('button', { name: 'Tải lại', exact: true }).click()
  await failed.page.getByRole('combobox', { name: 'Nhân viên lấy hàng', exact: true }).click()
  await failed.page.locator('div[role=option]').filter({ hasText: 'Nhân viên Lấy Hàng' }).waitFor()
  console.log('PASS assignee lookup failure can be retried')
  await failed.context.close()
  console.log('Passed 4 management return pickup checks.')
} finally { await browser.close() }
