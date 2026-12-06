import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.RETURNS_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.RETURNS_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.RETURNS_BROWSER_CHANNEL || 'msedge' })
const base = process.env.RETURNS_TEST_URL || 'http://127.0.0.1:5177'
const id = '00000000-0000-4000-8000-000000000001'
const member = { storeMemberId: '00000000-0000-4000-8000-000000000099', fullName: 'Nhân viên Lấy Hàng', phoneNumber: '0909000111' }
const address = { recipientName: 'Nông dân', recipientPhone: '0900000000', addressLine: 'Ấp 1', province: 'Cần Thơ', district: null, ward: null }
const ret = { id, orderId: id, orderNumber: 'DH-01', returnNumber: 'RT-01', status: 'APPROVED', requestedAt: '2026-12-01T03:00:00Z', approvedAt: '2026-12-01T04:00:00Z', totalReturnAmount: 10000, totalRefundAmount: 0, totalDebtAdjustment: 0, reasonSummary: 'Lỗi chất lượng', items: [], refunds: [], customerName: 'Nông dân', collection: { method: 'STAFF_PICKUP', address, assignedTo: null, assignedAt: null, pickups: [] } }
const attempt = (status, extra = {}) => ({ id: `00000000-0000-4000-8000-0000000001${status.length}`, status, assignedTo: member, scheduledAt: null, note: null, pickedUpAt: null, proofImageUrl: null, failedAt: null, failureReason: null, cancelledAt: null, cancelReason: null, createdAt: '2026-12-01T05:00:00Z', ...extra })
const OWNER = ['RETURNS.READ', 'RETURNS.APPROVE', 'RETURNS.RECEIVE', 'ORDERS.READ']

async function fixture({ role = 'STORE_OWNER', status = 'APPROVED', failStaff = false, permissions, collection, path: start } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'pickup.test.token'))
  const state = { ret: structuredClone({ ...ret, status, ...(collection ? { collection } : {}) }), writes: [], calls: [], listQueries: [], staffReads: 0, failStaff, errors: [] }
  const granted = permissions ?? (role === 'STORE_OWNER' ? OWNER : ['RETURNS.READ', 'ORDERS.READ'])
  await context.route('**/api/**', async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    const json = (body, code = 200) => route.fulfill({ status: code, contentType: 'application/json', body: JSON.stringify(body) })
    const c = state.ret.collection
    if (path === '/api/auth/me') return json({ id, fullName: 'Kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ role, permissions: granted })
    if (path === '/api/returns/pickup-staff') { state.staffReads++; return state.failStaff ? json({ detail: 'Lỗi tải người lấy' }, 500) : json([member]) }
    if (path.endsWith('/assign-pickup')) {
      const body = req.postDataJSON(); state.writes.push(body); state.calls.push('assign')
      const open = c.pickups.find(p => p.status === 'ASSIGNED')
      if (open && open.assignedTo.storeMemberId === body.storeMemberId) Object.assign(open, { scheduledAt: body.scheduledAt, note: body.note })
      else c.pickups.unshift(attempt('ASSIGNED', { scheduledAt: body.scheduledAt, note: body.note }))
      c.assignedTo = member; c.assignedAt = '2026-12-01T05:00:00Z'
      return json(state.ret)
    }
    if (path.endsWith('/cancel-pickup')) {
      const body = req.postDataJSON(); state.calls.push(`cancel-pickup:${body.reason}`)
      const open = c.pickups.find(p => p.status === 'ASSIGNED'); Object.assign(open, { status: 'CANCELLED', cancelledAt: '2026-12-01T06:00:00Z', cancelReason: body.reason })
      c.assignedTo = null; c.assignedAt = null
      return json(state.ret)
    }
    if (path.endsWith('/collection-method')) {
      const body = req.postDataJSON(); state.writes.push(body); state.calls.push(`method:${body.collectionMethod}`)
      if (body.collectionMethod === 'STORE_DROP_OFF') {
        c.pickups.filter(p => p.status === 'ASSIGNED').forEach(p => Object.assign(p, { status: 'CANCELLED', cancelledAt: '2026-12-01T06:00:00Z', cancelReason: 'Khách tự mang hàng đến cửa hàng.' }))
        Object.assign(c, { method: 'STORE_DROP_OFF', address: null, assignedTo: null, assignedAt: null })
      } else Object.assign(c, { method: 'STAFF_PICKUP', address: { ward: null, district: null, ...body.pickupAddress } })
      return json(state.ret)
    }
    if (path === `/api/returns/${id}`) return json(state.ret)
    if (path === '/api/returns') {
      state.listQueries.push(Object.fromEntries(url.searchParams))
      return json({ items: [{ id, returnNumber: 'RT-01', orderId: id, orderNumber: 'DH-01', farmerProfileId: null, customerName: 'Nông dân', status: 'APPROVED', totalReturnAmount: 10000, totalRefundAmount: 0, requestedAt: '2026-12-01T03:00:00Z', collectionMethod: 'STAFF_PICKUP', pickupStatus: 'FAILED' }], page: 1, pageSize: 10, totalCount: 1, totalPages: 1 })
    }
    if (path.endsWith('/returnable')) return json({ items: [] })
    if (path === `/api/orders/${id}`) return json({ id, items: [] })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    return json({ items: [], totalCount: 0, totalPages: 0 })
  })
  const page = await context.newPage(); page.on('pageerror', e => state.errors.push(e.message))
  const area = role === 'STORE_OWNER' ? 'agent' : 'sales'
  await page.goto(`${base}/${area}/${start ?? `returns/${id}`}`)
  if (!start) await page.getByRole('region', { name: 'Lấy hàng trả', exact: true }).waitFor()
  return { page, state, context, region: page.getByRole('region', { name: 'Lấy hàng trả', exact: true }) }
}

const receiveButton = page => page.getByRole('button', { name: 'Đã nhận hàng trả về', exact: true })
const choose = async (f, name) => {
  await f.region.getByRole('combobox', { name: 'Nhân viên lấy hàng', exact: true }).click()
  await f.page.locator('div[role=option]').filter({ hasText: name }).click()
}
let passed = 0
const pass = text => { passed++; console.log(`PASS ${text}`) }

try {
  const f = await fixture()
  await f.region.getByText('Ấp 1, Cần Thơ', { exact: true }).waitFor()
  assert.equal(await receiveButton(f.page).isDisabled(), true, 'nobody collected the goods yet')
  await choose(f, 'Nhân viên Lấy Hàng')
  await f.region.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).click()
  await f.region.getByRole('link', { name: '0909000111', exact: true }).first().waitFor()
  assert.deepEqual(f.state.writes, [{ storeMemberId: member.storeMemberId, scheduledAt: null, note: null }])
  assert.deepEqual(f.state.errors, [])
  pass('approved pickup shows address, assigns the correct store member and keeps receive locked')

  // A past day offers no time (the API refuses a past appointment too): error shown, button locked, nothing sent.
  const pad = n => String(n).padStart(2, '0')
  const day = offset => new Date(Date.now() + offset * 86400000)
  const dayText = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
  const hours = f.region.getByLabel('Giờ hẹn lấy hàng (giờ)', { exact: true })
  await f.region.getByLabel('Giờ hẹn lấy hàng', { exact: true }).fill(dayText(day(-3)))
  await f.region.getByTestId('pickup-schedule-error').filter({ hasText: 'Chọn giờ hẹn' }).waitFor()
  assert.equal(await hours.locator('option:not([value=""]):not([disabled])').count(), 0, 'no hour of a past day can be picked')
  assert.equal(await f.region.getByRole('button', { name: 'Cập nhật lịch hẹn', exact: true }).isDisabled(), true)
  assert.equal(f.state.writes.length, 1)
  pass('a past day offers no time and cannot be sent')

  // "Ngày mai" fills only the day; the time comes from the hour and minute lists.
  await f.region.getByRole('button', { name: 'Ngày mai', exact: true }).click()
  assert.equal(await f.region.getByLabel('Giờ hẹn lấy hàng', { exact: true }).inputValue(), dayText(day(1)))
  assert.equal(await hours.inputValue(), '')
  pass('"Ngày mai" picks the day and leaves the time to the user')

  // Same staff member: only the appointment and note move; the history shows the attempt.
  const later = day(2)
  await f.region.getByLabel('Giờ hẹn lấy hàng', { exact: true }).fill(dayText(later))
  await hours.selectOption('09')
  await f.region.getByLabel('Giờ hẹn lấy hàng (phút)', { exact: true }).selectOption('30')
  assert.equal(await f.region.getByTestId('pickup-schedule-error').count(), 0)
  await f.region.getByLabel('Ghi chú cho nhân viên', { exact: true }).fill('Gọi trước khi đến')
  await f.region.getByRole('button', { name: 'Cập nhật lịch hẹn', exact: true }).click()
  await f.region.getByText('Ghi chú: Gọi trước khi đến', { exact: true }).waitFor()
  const moved = f.state.writes[1]
  assert.equal(moved.storeMemberId, member.storeMemberId)
  assert.equal(new Date(moved.scheduledAt).getTime(), new Date(later.getFullYear(), later.getMonth(), later.getDate(), 9, 30).getTime())
  assert.equal(moved.note, 'Gọi trước khi đến')
  assert.equal(await f.region.getByRole('list', { name: 'Các lượt đi lấy hàng' }).getByRole('listitem').count(), 1)
  pass('the appointment and note are sent and the same attempt is updated')

  // The store calls the staff member off with a reason; the attempt stays in the history.
  await f.region.getByRole('button', { name: 'Hủy lượt lấy hàng', exact: true }).click()
  const dialog = f.page.getByRole('dialog').last()
  assert.equal(await dialog.getByRole('button', { name: 'Hủy lượt lấy', exact: true }).isDisabled(), true)
  await dialog.getByLabel('Lý do (bắt buộc)').fill('Hẹn lại tuần sau')
  await dialog.getByRole('button', { name: 'Hủy lượt lấy', exact: true }).click()
  await f.region.getByText(/Đã hủy lúc .*: Hẹn lại tuần sau/).waitFor()
  assert.ok(f.state.calls.includes('cancel-pickup:Hẹn lại tuần sau'))
  await f.region.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).waitFor()
  assert.deepEqual(f.state.errors, [])
  pass('an assigned attempt is cancelled with a reason and kept in the history')
  await f.context.close()

  const readOnly = await fixture({ role: 'SALES_STAFF' })
  assert.equal(await readOnly.page.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).count(), 0)
  assert.equal(await readOnly.region.getByRole('button', { name: 'Khách tự mang hàng đến', exact: true }).count(), 0)
  assert.equal(readOnly.state.staffReads, 0)
  pass('read-only staff cannot load or assign pickup staff, nor change the collection method')
  await readOnly.context.close()

  const requested = await fixture({ status: 'REQUESTED' })
  assert.equal(await requested.page.getByRole('button', { name: 'Phân công lấy hàng', exact: true }).count(), 0)
  assert.equal(requested.state.staffReads, 0)
  pass('pickup assignment stays unavailable before approval')
  await requested.context.close()

  const failed = await fixture({ failStaff: true })
  await failed.page.getByRole('alert').filter({ hasText: 'Lỗi tải người lấy' }).waitFor()
  failed.state.failStaff = false
  await failed.page.getByRole('button', { name: 'Tải lại', exact: true }).click()
  await failed.page.getByRole('combobox', { name: 'Nhân viên lấy hàng', exact: true }).click()
  await failed.page.locator('div[role=option]').filter({ hasText: 'Nhân viên Lấy Hàng' }).waitFor()
  pass('assignee lookup failure can be retried')
  await failed.context.close()

  // Picked up: receive opens, nothing else can change; a failed earlier attempt shows its reason.
  const held = await fixture({ collection: { method: 'STAFF_PICKUP', address, assignedTo: member, assignedAt: '2026-12-01T05:00:00Z', pickups: [
    attempt('PICKED_UP', { pickedUpAt: '2026-12-01T08:00:00Z', proofImageUrl: 'https://storage.test/proof.jpg' }),
    attempt('FAILED', { failedAt: '2026-12-01T06:00:00Z', failureReason: 'Khách vắng nhà' }),
  ] } })
  await held.region.getByText(/Không lấy được lúc .*: Khách vắng nhà/).waitFor()
  assert.equal(await held.region.getByRole('link', { name: 'Xem ảnh', exact: true }).getAttribute('href'), 'https://storage.test/proof.jpg')
  assert.equal(await receiveButton(held.page).isDisabled(), false)
  assert.equal(await held.region.getByRole('combobox', { name: 'Nhân viên lấy hàng', exact: true }).count(), 0)
  assert.equal(await held.region.getByRole('button', { name: 'Khách tự mang hàng đến', exact: true }).count(), 0)
  pass('picked-up goods unlock receive, show the photo and the earlier failure, and lock other changes')
  await held.context.close()

  // Counter staff switch both ways (RETURNS.RECEIVE): to a staff pickup with an address, then back to a drop-off.
  const counter = await fixture({ role: 'SALES_STAFF', permissions: ['RETURNS.READ', 'RETURNS.RECEIVE', 'ORDERS.READ'],
    collection: { method: 'STORE_DROP_OFF', address: null, assignedTo: null, assignedAt: null, pickups: [] } })
  await counter.region.getByRole('heading', { name: 'Cách nhận hàng trả: Khách mang đến', exact: true }).waitFor()
  assert.equal(await receiveButton(counter.page).isDisabled(), false)
  await counter.region.getByRole('button', { name: 'Cử nhân viên đến lấy', exact: true }).click()
  const form = counter.page.getByRole('dialog').last()
  assert.equal(await form.getByRole('button', { name: 'Lưu địa chỉ lấy hàng', exact: true }).isDisabled(), true)
  await form.getByLabel('Số điện thoại', { exact: true }).fill('0918234567')
  await form.getByLabel('Số nhà, đường, ấp', { exact: true }).fill('Ấp 2')
  await form.getByLabel('Tỉnh/thành phố', { exact: true }).fill('Cần Thơ')
  await form.getByRole('button', { name: 'Lưu địa chỉ lấy hàng', exact: true }).click()
  await counter.region.getByText('Ấp 2, Cần Thơ', { exact: true }).waitFor()
  assert.deepEqual(counter.state.writes[0], { collectionMethod: 'STAFF_PICKUP', pickupAddress: { recipientName: 'Nông dân', recipientPhone: '0918234567', addressLine: 'Ấp 2', province: 'Cần Thơ', ward: null, district: null } })
  assert.equal(await receiveButton(counter.page).isDisabled(), true)
  await counter.region.getByRole('button', { name: 'Khách tự mang hàng đến', exact: true }).click()
  await counter.page.getByRole('dialog').last().getByRole('button', { name: 'Chuyển sang khách mang đến', exact: true }).click()
  await counter.region.getByRole('heading', { name: 'Cách nhận hàng trả: Khách mang đến', exact: true }).waitFor()
  assert.deepEqual(counter.state.calls, ['method:STAFF_PICKUP', 'method:STORE_DROP_OFF'])
  assert.deepEqual(counter.state.errors, [])
  pass('counter staff switch the collection method both ways')
  await counter.context.close()

  // The list shows how the goods come back and filters by the latest attempt.
  const list = await fixture({ path: 'returns' })
  const table = list.page.getByRole('table')
  await table.getByText('Nhân viên đến lấy', { exact: true }).waitFor()
  await table.getByText('Không lấy được', { exact: true }).waitFor()
  await list.page.getByRole('combobox', { name: 'Lượt lấy hàng', exact: true }).click()
  await list.page.locator('div[role=option]').filter({ hasText: 'Không lấy được' }).click()
  for (let i = 0; i < 40 && !list.state.listQueries.some(q => q.pickupStatus === 'FAILED'); i++) await list.page.waitForTimeout(100)
  assert.ok(list.state.listQueries.some(q => q.pickupStatus === 'FAILED'), JSON.stringify(list.state.listQueries))
  assert.deepEqual(list.state.errors, [])
  pass('the list shows the collection method and pickup status and filters by it')
  await list.context.close()

  console.log(`Passed ${passed} management return pickup checks.`)
} finally { await browser.close() }
