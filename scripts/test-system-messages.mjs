import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

// "Tin nhắn hệ thống" (AUTH_NOTIFICATIONS_OPERATIONS.md, 2026-11-30): the Admin reads the simulated SMS the system sent, codes
// included; nobody else sees the page. Every /api request is mocked; no backend is called.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const failures = []
let checks = 0

const message = (id, minutesAgo, destination, purpose, code, text) => ({
  id, sentAt: new Date(Date.now() - minutesAgo * 60000).toISOString(), destination, purpose, code, text,
})
const initial = [
  message('m3', 1, '0987650101', 'PasswordReset', '482913', 'AgriSage: ma dat lai mat khau 482913, het han sau 10 phut.'),
  message('m2', 3, '0987650101', 'PhoneVerification', '175320', 'AgriSage: ma xac minh 175320, het han sau 10 phut.'),
  message('m1', 60, '0912000111', 'DebtReminder', null, 'AgriSage: Nhac no 1.250.000d, han tra 05/12/2026.'),
]

async function session({ role, permissions, width = 1440, height = 900 }) {
  const context = await browser.newContext({ viewport: { width, height } })
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'system-messages-test'))
  const state = { messages: [...initial], requests: [] }
  await context.route('**/api/**', async (route) => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    const json = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (url.pathname === '/api/realtime/negotiate') return route.abort()
    if (url.pathname === '/api/auth/me') return json({ id: 'u-admin', fullName: 'Người kiểm thử', role, status: 'ACTIVE' })
    if (url.pathname === '/api/me/permissions') return json({ permissions })
    if (url.pathname.endsWith('/unread-count')) return json({ count: 0 })
    if (url.pathname === '/api/admin/system-messages') {
      state.requests.push(Object.fromEntries(url.searchParams))
      if (!permissions.includes('SYSTEM_MESSAGES.READ')) return json({ title: 'Forbidden', status: 403 }, 403)
      const phone = url.searchParams.get('phone') ?? ''
      const items = state.messages.filter((m) => m.destination.includes(phone))
      return json({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
    }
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

const ADMIN = ['SYSTEM_MESSAGES.READ', 'AUDIT.READ', 'STAFF.READ', 'PERMISSIONS.MANAGE_ROLES']

{
  const { context, page, state } = await session({ role: 'ADMIN', permissions: ADMIN })
  await check('admin: the menu leads to the page, newest first, with the codes and their purpose', async () => {
    await page.goto(base + '/')
    await page.locator('aside nav a[href="/admin/system-messages"]').click()
    await page.waitForURL(base + '/admin/system-messages')
    await page.locator('#main-content').getByRole('heading', { name: 'Tin nhắn hệ thống', level: 1 }).waitFor()
    await page.getByTestId('simulated-note').waitFor()
    const codes = await page.getByTestId('message-code').allTextContents()
    assert.deepEqual(codes, ['482913', '175320'])
    const rows = page.locator('tbody tr[data-message-id]')
    assert.equal(await rows.count(), 3)
    await rows.nth(0).getByText('Đặt lại mật khẩu').waitFor()
    await rows.nth(1).getByText('Xác minh số điện thoại').waitFor()
    await rows.nth(2).getByText('Nhắc nợ').waitFor()
    assert.equal(await rows.nth(2).getByTestId('message-code').count(), 0, 'a debt reminder has no code')
  })

  await check('admin: the code is copied in one click', async () => {
    await page.getByRole('button', { name: 'Sao chép mã 175320' }).click()
    await page.getByText('Đã sao chép mã 175320').waitFor()
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '175320')
  })

  await check('admin: a code sent a moment ago shows up by itself (refresh every 5 s)', async () => {
    state.messages.unshift(message('m4', 0, '0987650202', 'PhoneVerification', '600123', 'AgriSage: ma xac minh 600123, het han sau 10 phut.'))
    await page.getByTestId('message-code').filter({ hasText: '600123' }).waitFor({ timeout: 9000 })
  })

  await check('admin: filtering by part of the number asks the API with digits only', async () => {
    await page.getByPlaceholder('Lọc theo số điện thoại...').fill('650 101')
    await page.getByRole('button', { name: 'Lọc', exact: true }).click()
    await page.waitForFunction(() => document.querySelectorAll('tbody tr[data-message-id]').length === 2)
    assert.equal(state.requests.at(-1).phone, '650101')
  })
  await context.close()
}

{
  const { context, page } = await session({ role: 'ADMIN', permissions: ADMIN, width: 390, height: 844 })
  await check('admin on a phone (390 px): the table scrolls inside its box, the page does not', async () => {
    await page.goto(base + '/admin/system-messages')
    await page.getByTestId('message-code').first().waitFor()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    assert.ok(overflow <= 1, `page scrolls sideways by ${overflow}px`)
  })
  await context.close()
}

{
  const { context, page, state } = await session({ role: 'STORE_OWNER', permissions: ['AUDIT.READ', 'ORDERS.READ'] })
  await check('store owner: no menu item, and the address does not show the codes', async () => {
    await page.goto(base + '/agent')
    await page.locator('aside nav a').first().waitFor()
    assert.equal(await page.locator('aside nav a[href="/admin/system-messages"]').count(), 0)
    await page.goto(base + '/admin/system-messages')
    await page.waitForTimeout(1500)
    assert.equal(await page.getByTestId('message-code').count(), 0)
    assert.equal(state.requests.length, 0, 'the page never asked for the messages')
  })
  await context.close()
}

await browser.close()
if (failures.length) {
  console.error(`\n${failures.length} failure(s):\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
console.log(`\n${checks} system message checks passed.`)
