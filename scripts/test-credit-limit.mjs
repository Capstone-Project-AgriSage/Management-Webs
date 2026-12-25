import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

// Credit limit maximum (decision 2026-12-01): a credit limit field (a customer's credit, a tier's default) refuses more than
// 500.000.000 đ while typing, writes the amount out under the field, and shows the API's own reason when the API refuses.
// Every API request is intercepted; no live store is read or written.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const failures = []
let checks = 0
const pass = message => { checks++; console.log('PASS ' + message) }

const FARMER = 'farmer-1'
const API_REASON = 'The credit limit must be between 0 and 500,000,000 VND, with at most two decimals.'
const tier = { id: 'tier-1', code: 'STANDARD', name: 'Hạng thường', description: null, defaultCreditLimit: 20000000, defaultPaymentTermDays: 30, isActive: true, profileCount: 1, groups: [] }
const customer = {
  id: FARMER, userId: 'user-1', customerCode: 'KH001', fullName: 'Nguyễn Văn An', phoneNumber: '0901234567', email: null, customerType: 'REGISTERED',
  customerGroup: null, status: 'ACTIVE', notes: null, totalOrders: 0, totalPurchaseAmount: 0, currentDebt: 0, creditLimit: 20000000, allowCreditPurchase: true,
  reservedCredit: 0, availableCredit: 20000000, paymentTermDays: 30, createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z', address: null, debtSummary: null,
}
const credit = {
  profileId: 'cp-1', farmerProfileId: FARMER, status: 'ACTIVE', creditTier: { id: tier.id, code: tier.code, name: tier.name }, creditLimit: 20000000, paymentTermDays: 30,
  outstandingReceivable: 0, reservedCredit: 0, availableCredit: 20000000, approvedBy: 'owner', approvedAt: '2026-11-01T00:00:00Z', note: null, version: 1,
  allowCreditPurchase: true, overdueAmount: 0, hasOverdueDebt: false, totalPaid: 0, openDebtCount: 0, oldestDueDate: null,
}

async function session() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'credit-limit'))
  const state = { writes: [], refuse: false }
  await context.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/realtime/negotiate') return route.abort()
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {})
    const paged = (items = []) => ({ items, page: 1, pageSize: 20, totalCount: items.length, totalPages: 1 })
    if (method !== 'GET') {
      state.writes.push({ method, path, body: request.postDataJSON() })
      if (method === 'PUT' && path === `/api/customers/${FARMER}/credit/limit`) {
        if (state.refuse) return json({ title: 'One or more validation errors occurred.', status: 400, errors: { creditLimit: [API_REASON] } }, 400)
        return json({ ...credit, creditLimit: request.postDataJSON().creditLimit })
      }
      if (method === 'POST' && path === '/api/credit-tiers') return json({ ...tier, id: 'tier-2', ...request.postDataJSON() }, 201)
      failures.push(`Unexpected write ${method} ${path}`)
      return route.abort()
    }
    if (path === '/api/auth/me') return json({ id: 'owner', fullName: 'Chủ cửa hàng', role: 'STORE_OWNER', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions: ['CUSTOMERS.READ', 'CREDIT.READ', 'CREDIT.CREATE', 'CREDIT.UPDATE', 'CREDIT_TIERS.READ', 'CREDIT_TIERS.CREATE', 'CREDIT_TIERS.UPDATE', 'CUSTOMER_GROUPS.READ'] })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/customers') return json(paged([customer]))
    if (path === `/api/customers/${FARMER}`) return json(customer)
    if (path === `/api/customers/${FARMER}/credit`) return json(credit)
    if (path === `/api/customers/${FARMER}/credit/history` || path === `/api/customers/${FARMER}/credit/reservations`) return json([])
    if (path === '/api/credit-tiers') return json(paged([tier]))
    return json(paged([]))
  })
  const page = await context.newPage()
  page.on('pageerror', error => failures.push(`Page error: ${error.message}`))
  return { context, page, state }
}

try {
  const { context, page, state } = await session()
  await page.goto(`${base}/agent/farmers`)
  await page.getByRole('button', { name: `Thao tác khách hàng ${customer.fullName}` }).click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết' }).click()
  await page.getByRole('tab', { name: 'Tín dụng' }).click()
  await page.getByRole('button', { name: 'Ưu đãi mua chịu' }).click()
  const preference = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Ưu đãi mua chịu' }) })
  await preference.getByLabel(/Lãi trong kỳ/).fill('0')
  await preference.getByLabel(/Lý do/).fill('Hỗ trợ mùa vụ')
  await preference.getByRole('button', { name: 'Lưu ưu đãi' }).click()
  assert.equal(state.writes.length, 0)
  await preference.getByLabel(/Hiệu lực đến/).fill('2099-01-01')
  await preference.getByRole('button', { name: 'Lưu ưu đãi' }).click()
  await preference.waitFor({ state: 'hidden' })
  assert.deepEqual(state.writes.pop(), { method: 'PUT', path: `/api/customers/${FARMER}/credit/limit`, body: {
    creditLimit: 20000000, version: 1, reason: 'Hỗ trợ mùa vụ', preference: { monthlyRate: 0, months: null, until: '2099-01-01' },
  } })
  const openLimit = async () => {
    await page.getByRole('button', { name: 'Đổi hạn mức / hạng' }).click()
    const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Đổi hạn mức / hạng tín dụng' }) })
    await dialog.waitFor()
    return { dialog, limit: dialog.getByLabel(/Hạn mức mới/), note: dialog.locator('#prompt-creditLimit-note'), save: dialog.getByRole('button', { name: 'Lưu' }) }
  }

  let { dialog, limit, note, save } = await openLimit()
  await dialog.getByLabel(/Lý do/).fill('Khách trả đúng hạn')
  assert.equal(await note.innerText(), '= 20.000.000 đ', 'the current limit is written out')
  await limit.fill('5000000000')
  assert.equal(await note.innerText(), 'Hạn mức tối đa 500.000.000 đ.')
  assert.equal(await limit.getAttribute('aria-invalid'), 'true')
  assert.equal(await limit.getAttribute('max'), '500000000')
  assert.ok(await save.isDisabled(), 'an amount over the maximum cannot be saved')
  assert.equal(await dialog.getByText('Tối đa 500.000.000 đ.', { exact: true }).count(), 0, 'the hint hides while the error says the same')
  await limit.fill('12.345')
  assert.equal(await note.innerText(), 'Hạn mức là số tiền không âm, tối đa 2 chữ số thập phân.')
  assert.ok(await save.isDisabled())
  assert.equal(state.writes.length, 0, 'nothing is sent while the amount is refused')
  pass('Typing more than 500.000.000 đ (or a malformed amount) is refused at once and cannot be saved')

  await limit.fill('500000000')
  assert.equal(await note.innerText(), '= 500.000.000 đ')
  assert.equal(await limit.getAttribute('aria-invalid'), null)
  assert.ok(await save.isEnabled())
  await save.click()
  await page.getByText('Đã cập nhật hạn mức').waitFor()
  assert.deepEqual(state.writes.at(-1), { method: 'PUT', path: `/api/customers/${FARMER}/credit/limit`, body: { creditLimit: 500000000, reason: 'Khách trả đúng hạn', creditTierId: null } })
  pass('Exactly the maximum is accepted and sent as a number, with the amount written out while typing')

  // When the API itself refuses (another rule, or an older page), the toast says the API's reason, not the generic title.
  state.refuse = true
  ;({ dialog, limit, note, save } = await openLimit())
  await limit.fill('50000000')
  await dialog.getByLabel(/Lý do/).fill('Thử lại')
  await save.click()
  await page.getByText(API_REASON).waitFor()
  assert.equal(await page.getByText('One or more validation errors occurred.').count(), 0)
  pass('A refusal from the API shows its own reason for the field')
  await context.close()

  // A tier's default limit follows the same maximum.
  const tiers = await session()
  await tiers.page.goto(`${base}/agent/credit-config`)
  await tiers.page.getByRole('tab', { name: 'Hạng tín dụng' }).click()
  await tiers.page.getByRole('button', { name: 'Thêm hạng' }).click()
  const tierDialog = tiers.page.getByRole('dialog').filter({ has: tiers.page.getByRole('heading', { name: 'Thêm hạng tín dụng' }) })
  assert.equal(await tierDialog.getByLabel(/Mã hạng/).count(), 0)
  await tierDialog.getByLabel(/Lý do thiết lập/).fill('Test chính sách hạng')
  await tierDialog.getByLabel(/Kỳ hạn trả góp/).fill('3,6')
  await tierDialog.getByLabel(/Tên hạng/).fill('Khách quen')
  await tierDialog.getByLabel(/Thời hạn nợ/).fill('60')
  const defaultLimit = tierDialog.getByLabel(/Hạn mức mặc định/)
  await defaultLimit.fill('600000000')
  assert.equal(await tierDialog.locator('#prompt-defaultCreditLimit-note').innerText(), 'Hạn mức tối đa 500.000.000 đ.')
  assert.ok(await tierDialog.getByRole('button', { name: 'Tạo hạng' }).isDisabled())
  await defaultLimit.fill('30000000')
  assert.equal(await tierDialog.locator('#prompt-defaultCreditLimit-note').innerText(), '= 30.000.000 đ')
  await tierDialog.getByRole('button', { name: 'Tạo hạng' }).click()
  for (let waited = 0; !tiers.state.writes.length && waited < 5000; waited += 100) await tiers.page.waitForTimeout(100)
  assert.equal(tiers.state.writes.at(-1)?.path, '/api/credit-tiers')
  assert.equal(tiers.state.writes.at(-1)?.body.defaultCreditLimit, 30000000)
  assert.equal('code' in tiers.state.writes.at(-1).body, false)
  assert.deepEqual(tiers.state.writes.at(-1).body.restrictions.months, [3, 6])
  pass("A tier's default limit is held to the same maximum")
  await tiers.context.close()
} catch (error) {
  failures.push(error.stack || String(error))
} finally {
  await browser.close()
}

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log(`Credit limit checks passed (${checks})`)
