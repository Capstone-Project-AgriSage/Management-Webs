import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

// "Thông tin cửa hàng" (STORE.md). All API traffic is mocked; nothing is sent to a real store backend.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const pageErrors = []

const initialStore = {
  id: 'store-1', code: 'AGRISAGE-01', name: 'Cửa hàng AgriSage', addressLine: '12 Đường 3/2', ward: 'Xuân Khánh', district: 'Ninh Kiều',
  province: 'Cần Thơ', phoneNumber: '0901234567', email: 'cuahang@example.test', taxCode: null, status: 'Active', updatedAt: '2026-12-07T03:00:00Z',
}
const READ = ['STORE.READ']
const OWNER = ['STORE.READ', 'STORE.UPDATE']

async function session(role, permissions, { failLoad = false, failSave = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'store-settings-test'))
  const state = { store: { ...initialStore }, requests: [], loads: 0, puts: [], failLoad, failSave }
  await context.route('**/api/**', async route => {
    const req = route.request()
    const path = new URL(req.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    const method = req.method()
    if (path === '/api/realtime/negotiate') return route.abort()
    const body = req.postData() ? JSON.parse(req.postData()) : null
    state.requests.push({ path, method, body })
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (path === '/api/auth/me') return json({ id: 'user-1', fullName: 'Người dùng kiểm thử', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/me/notifications') return json({ items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 1 })
    if (path === '/api/auth/sessions') return json([])
    if (path === '/api/store' && method === 'GET') {
      state.loads++
      if (state.failLoad) return json({ title: 'Lỗi máy chủ', detail: 'Máy chủ tạm thời không phản hồi.' }, 503)
      return json(state.store)
    }
    if (path === '/api/store' && method === 'PUT') {
      state.puts.push(body)
      if (state.failSave) return json(state.failSave.body, state.failSave.status)
      state.store = {
        ...state.store, name: body.name.trim(), addressLine: body.addressLine.trim(), province: body.province.trim(),
        ward: body.ward.trim() || null, district: body.district.trim() || null, phoneNumber: body.phoneNumber.trim() || null,
        email: body.email.trim().toLowerCase() || null, taxCode: body.taxCode.trim() || null, updatedAt: '2026-12-07T08:30:00Z',
      }
      return json(state.store)
    }
    return json({ title: 'Not mocked', detail: `${method} ${path}` }, 404)
  })
  const page = await context.newPage()
  page.on('pageerror', error => pageErrors.push(error.message))
  return { context, page, state }
}

const region = page => page.getByRole('region', { name: 'Thông tin cửa hàng' })
const storeRequests = state => state.requests.filter(r => r.path === '/api/store')

async function fillStoreForm(page, values) {
  for (const [name, value] of Object.entries(values)) await page.locator(`#store-${name}`).fill(value)
}

// 1. Store Owner: view, validation, save, server errors, cancel.
{
  const { context, page, state } = await session('STORE_OWNER', OWNER)
  await page.goto(`${base}/agent/settings`)
  const panel = region(page)
  await panel.getByText('Cửa hàng AgriSage', { exact: true }).waitFor()
  for (const text of ['12 Đường 3/2', 'Xuân Khánh', 'Ninh Kiều', 'Cần Thơ', '0901234567', 'cuahang@example.test', 'AGRISAGE-01'])
    assert.equal(await panel.getByText(text, { exact: true }).count(), 1, `view shows ${text}`)
  assert.equal(await panel.getByText('Chưa cập nhật').count(), 1, 'the empty tax code is shown as "Chưa cập nhật"')
  assert.equal(await page.getByText('chưa có API cập nhật').count(), 0, 'the old placeholder line is gone')
  assert.equal(await page.getByText('Tài khoản và mật khẩu').count(), 1, 'the password section is still there')

  await panel.getByRole('button', { name: 'Chỉnh sửa' }).click()
  assert.equal(await page.locator('#store-name').inputValue(), 'Cửa hàng AgriSage')

  // Required fields.
  await fillStoreForm(page, { name: '  ', addressLine: '', province: '' })
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  assert.equal(await panel.getByText('Nhập tên cửa hàng.').count(), 1)
  assert.equal(await panel.getByText('Nhập địa chỉ.').count(), 1)
  assert.equal(await panel.getByText('Nhập tỉnh/thành.').count(), 1)
  assert.equal(await page.locator('#store-name').getAttribute('aria-invalid'), 'true')
  assert.equal(state.puts.length, 0, 'invalid required fields are not sent')

  // Optional fields are checked only when filled.
  await fillStoreForm(page, { name: 'Cửa hàng AgriSage', addressLine: '12 Đường 3/2', province: 'Cần Thơ', phoneNumber: '12345', email: 'khong-hop-le', taxCode: '12AB' })
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  assert.equal(await panel.getByText('Email không hợp lệ.').count(), 1)
  assert.equal(await panel.getByText(/Mã số thuế chỉ gồm số/).count(), 1)
  assert.equal(await panel.getByText(/Số điện thoại chỉ gồm số/).count(), 1)
  assert.equal(state.puts.length, 0, 'invalid optional fields are not sent')
  await page.locator('#store-email').fill('moi@example.test')
  assert.equal(await panel.getByText('Email không hợp lệ.').count(), 0, 'an error clears when the field is edited')

  // Server field errors are shown on their fields and the form stays open with the typed values.
  state.failSave = { status: 400, body: { title: 'Dữ liệu không hợp lệ', errors: { TaxCode: ['Mã số thuế đã được dùng.'] } } }
  await fillStoreForm(page, { phoneNumber: '0901234567', taxCode: '1234567890' })
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  await panel.getByText('Mã số thuế đã được dùng.').waitFor()
  assert.equal(await page.locator('#store-taxCode').inputValue(), '1234567890', 'typed values are kept after a server error')
  assert.equal(state.puts.length, 1)

  // A server failure without field errors shows its message and keeps the form.
  state.failSave = { status: 503, body: { title: 'Lỗi máy chủ', detail: 'Máy chủ tạm thời không phản hồi.' } }
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  await panel.getByText('Máy chủ tạm thời không phản hồi.').waitFor()
  assert.equal(await panel.getByRole('button', { name: 'Lưu thông tin' }).isEnabled(), true, 'the form can be submitted again')

  // Successful save: trimmed required text, optional text sent as typed, view updated, toast shown.
  state.failSave = null
  await fillStoreForm(page, { name: '  Cửa hàng Vật tư Nông nghiệp  ', ward: '', district: '  ' })
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  await page.getByText('Đã lưu thông tin cửa hàng.').waitFor()
  const sent = state.puts.at(-1)
  assert.deepEqual(sent, {
    name: 'Cửa hàng Vật tư Nông nghiệp', addressLine: '12 Đường 3/2', province: 'Cần Thơ', ward: '', district: '  ',
    phoneNumber: '0901234567', email: 'moi@example.test', taxCode: '1234567890',
  })
  await panel.getByText('Cửa hàng Vật tư Nông nghiệp', { exact: true }).waitFor()
  assert.equal(await panel.getByRole('button', { name: 'Chỉnh sửa' }).count(), 1, 'back to the view after saving')
  assert.equal(await panel.getByText('1234567890', { exact: true }).count(), 1)

  // Cancel throws the draft away.
  await panel.getByRole('button', { name: 'Chỉnh sửa' }).click()
  await page.locator('#store-name').fill('Tên chưa lưu')
  await panel.getByRole('button', { name: 'Hủy' }).click()
  assert.equal(await panel.getByText('Tên chưa lưu').count(), 0)
  assert.equal(await panel.getByText('Cửa hàng Vật tư Nông nghiệp', { exact: true }).count(), 1)
  assert.equal(state.puts.length, 3, 'cancel sends nothing')
  await context.close()
}

// 2. Sales Staff (STORE.READ only): read only, in "Cài đặt cá nhân".
{
  const { context, page, state } = await session('SALES_STAFF', READ)
  await page.goto(`${base}/sales/settings`)
  const panel = region(page)
  await panel.getByText('Cửa hàng AgriSage', { exact: true }).waitFor()
  assert.equal(await panel.getByRole('button', { name: 'Chỉnh sửa' }).count(), 0, 'no edit button without STORE.UPDATE')
  assert.equal(await panel.getByText(/Chỉ chủ cửa hàng và quản trị viên được sửa/).count(), 1)
  assert.equal(state.puts.length, 0)
  await context.close()
}

// 3. A staff member without STORE.READ sees no store panel and the page asks the API nothing about the store.
{
  const { context, page, state } = await session('SALES_STAFF', [])
  await page.goto(`${base}/sales/settings`)
  await page.getByText('Tài khoản và mật khẩu').waitFor()
  assert.equal(await region(page).count(), 0)
  assert.equal(storeRequests(state).length, 0, 'GET /api/store is not called without STORE.READ')
  await context.close()
}

// 4. A failed load offers a retry.
{
  const { context, page, state } = await session('STORE_OWNER', OWNER, { failLoad: true })
  await page.goto(`${base}/agent/settings`)
  const panel = region(page)
  await panel.getByText('Máy chủ tạm thời không phản hồi.').waitFor()
  assert.equal(await panel.getByRole('button', { name: 'Chỉnh sửa' }).count(), 0, 'nothing to edit before the store loaded')
  state.failLoad = false
  const loadsBeforeRetry = state.loads
  await panel.getByRole('button', { name: 'Thử lại' }).click()
  await panel.getByText('Cửa hàng AgriSage', { exact: true }).waitFor()
  assert.equal(state.loads, loadsBeforeRetry + 1, 'one more request after "Thử lại"')
  await context.close()
}

// 5. Admin: own page with a sidebar entry; no page without STORE.READ.
{
  const { context, page, state } = await session('ADMIN', OWNER)
  await page.goto(`${base}/admin`)
  await page.getByRole('link', { name: 'Thông tin cửa hàng' }).click()
  await page.waitForURL('**/admin/store')
  const panel = region(page)
  await panel.getByText('Cửa hàng AgriSage', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Chỉnh sửa' }).click()
  await page.locator('#store-name').fill('Cửa hàng do Admin sửa')
  await panel.getByRole('button', { name: 'Lưu thông tin' }).click()
  await panel.getByText('Cửa hàng do Admin sửa', { exact: true }).waitFor()
  assert.equal(state.puts.length, 1)
  await context.close()

  const denied = await session('ADMIN', [])
  await denied.page.goto(`${base}/admin/store`)
  await denied.page.waitForTimeout(800)
  assert.equal(await region(denied.page).count(), 0, 'the Admin page is closed without STORE.READ')
  assert.equal(storeRequests(denied.state).length, 0)
  await denied.context.close()
}

await browser.close()
assert.deepEqual(pageErrors, [], `unexpected page errors: ${pageErrors.join(' | ')}`)
console.log('store settings: all checks passed')
