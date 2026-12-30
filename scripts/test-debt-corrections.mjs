import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Taking back a repayment recorded by mistake, printing its receipt again, and the customer's debt statement, on the built UI
// against isolated fixtures. No real debt is read or changed.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = 'https://debt-corrections.test'
const dist = path.resolve(process.env.UI_TEST_DIST || 'dist')
const shots = process.env.UI_SCREENSHOT_DIR
const farmer = '11111111-1111-4111-8111-111111111111'
const paymentId = '22222222-2222-4222-8222-222222222222'
const at = '2026-12-30T03:00:00Z'
const owner = ['DEBT.READ', 'PAYMENTS.READ', 'CUSTOMERS.READ', 'DEBT.ADJUST', 'PAYMENTS.RECEIVE_CASH']
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const paid = { id: paymentId, paymentNumber: 'PAY-0001', paymentContext: 'DEBT_REPAYMENT', paymentMethod: 'CASH', amount: 5000000, currency: 'VND', status: 'PAID', payerFarmerProfileId: farmer, payerName: 'Nguyễn Văn An', confirmationSource: 'STAFF', confirmedBy: 'staff', confirmedAt: at, initiatedAt: at, note: null, unallocatedAmount: 0, debtBalanceAfter: 1200000, allocations: [{ id: 'a1', allocationType: 'DEBT', debtEntryId: 'e1', entryNumber: 'DE-001', orderId: null, orderNumber: null, allocatedAmount: 5000000, status: 'ACTIVE' }] }
const statement = (from, to) => ({
  farmerProfileId: farmer, fromDate: from, toDate: to, generatedAt: at,
  store: { name: 'Cửa hàng AgriSage', phoneNumber: '0900000000', address: 'Cần Thơ' }, customer: { name: 'Nguyễn Văn An', phoneNumber: '0901234567', address: 'Ô Môn, Cần Thơ' },
  opening: { principal: 1000000, interest: 0, overdueInterest: 0, total: 1000000 },
  lines: [
    { date: from, kind: 'PURCHASE', reference: 'OD-1', detail: '3', increase: 6000000, decrease: 0, balance: 7000000 },
    { date: from, kind: 'OVERDUE_INTEREST', reference: null, detail: '12/2026', increase: 15000, decrease: 0, balance: 7015000 },
    { date: to, kind: 'PAYMENT', reference: 'PAY-0001', detail: 'CASH', increase: 0, decrease: 5000000, balance: 2015000 }],
  totals: { purchases: 6000000, interest: 0, overdueInterest: 15000, payments: 5000000, returns: 0, reductions: 0 },
  closing: { principal: 2000000, interest: 0, overdueInterest: 15000, total: 2015000 },
  openEntries: [{ debtEntryId: 'e1', entryNumber: 'DE-001', orderNumber: 'OD-1', incurredOn: from, dueDate: from, overdueDays: 10, principal: 2000000, interest: 0, overdueInterest: 15000, total: 2015000 }], overdueAmount: 2015000 })

async function open({ codes = owner, role = 'STORE_OWNER', payment = paid, refuse = false, width = 1440 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } })
  await context.addInitScript(() => { localStorage.setItem('agrisage_token', 'debt-corrections-test'); window.printed = 0; window.print = () => { window.printed++ } })
  const state = { payment: structuredClone(payment), writes: [], statements: [], errors: [], refuse }
  await context.route(`${base}/**`, async r => {
    const pathname = new URL(r.request().url()).pathname
    const file = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html'
    await r.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html', body: await readFile(path.join(dist, file)) })
  })
  await context.route('**/api/**', async r => {
    const req = r.request(), url = new URL(req.url()), endpoint = url.pathname
    if (endpoint.includes('/realtime/')) return r.abort()
    const json = (data, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    if (endpoint.endsWith('/reverse')) {
      state.writes.push({ endpoint, body: req.postDataJSON() })
      if (state.refuse) return json({ detail: 'Goods of this debt were returned or exchanged after the repayment; it cannot be reversed.' }, 422)
      state.payment = { ...state.payment, status: 'CANCELLED', cancelledAt: at, reversedAt: at, reversedBy: 'Chủ cửa hàng', reversalReason: req.postDataJSON().reason, allocations: state.payment.allocations.map(a => ({ ...a, status: 'REVERSED' })) }
      return json(state.payment)
    }
    if (endpoint === '/api/auth/me') return json({ id: 'staff', fullName: 'Kiểm thử', role, status: 'ACTIVE' })
    if (endpoint === '/api/me/permissions') return json({ permissions: codes })
    if (endpoint.endsWith('/unread-count')) return json({ count: 0 })
    if (endpoint === `/api/customers/${farmer}`) return json({ id: farmer, fullName: 'Nguyễn Văn An', phoneNumber: '0901234567', customerCode: 'KH-001', status: 'ACTIVE', creditLimit: 20000000, reservedCredit: 0, availableCredit: 9000000 })
    if (endpoint === `/api/customers/${farmer}/debt`) return json({ id: 'account', farmerProfileId: farmer, currentBalance: 2015000, overdueAmount: 0, openEntryCount: 1, oldestDueDate: null, lastTransactionAt: at, groups: [] })
    if (endpoint === `/api/customers/${farmer}/debt/statement`) { state.statements.push([url.searchParams.get('FromDate'), url.searchParams.get('ToDate')]); return json(statement(...state.statements.at(-1))) }
    if (endpoint === `/api/customers/${farmer}/debt/transactions`) return json(paged([
      { id: 't2', transactionType: 'REVERSAL', status: 'REVERSED', amountDelta: 5000000, balanceAfter: 6200000, occurredAt: at, note: 'Nhập nhầm' },
      { id: 't1', transactionType: 'PAYMENT', status: 'REVERSED', amountDelta: -5000000, balanceAfter: 1200000, occurredAt: at, note: null }]))
    if (endpoint === '/api/payments/summary') return json({ count: 1, amount: 5000000 })
    if (endpoint === '/api/payments') return json(paged([state.payment]))
    if (endpoint === `/api/payments/${paymentId}`) return json(state.payment)
    return json(paged([]))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', error => state.errors.push(error.message))
  await page.goto(`${base}/${role === 'SALES_STAFF' ? 'sales' : 'agent'}/debts/${farmer}`)
  await page.getByRole('heading', { name: 'Nguyễn Văn An' }).waitFor()
  return { context, page, state, shot: async name => { if (shots) { await mkdir(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, name + '.png') }) } } }
}
async function openPayment(page) {
  await page.getByRole('tab', { name: 'Lịch sử thanh toán' }).click()
  await page.getByRole('button', { name: 'Thao tác phiếu PAY-0001' }).click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết' }).click()
  await page.getByRole('heading', { name: 'Phiếu thanh toán PAY-0001' }).waitFor()
}

const tests = {
  async 'the owner takes back a wrong repayment with a reason and sees what happened'() {
    const { context, page, state, shot } = await open()
    await openPayment(page)
    await page.getByRole('button', { name: 'Hủy ghi nhận khoản thu' }).click()
    const confirm = page.getByRole('button', { name: 'Hủy ghi nhận', exact: true })
    assert.equal(await confirm.isDisabled(), true, 'a reason is required')
    await page.getByLabel('Lý do hủy ghi nhận *').fill('  Nhập nhầm 500.000 thành 5.000.000  ')
    await shot('reverse-confirm')
    await confirm.click()
    await page.getByText('Đã hủy ghi nhận khoản thu. Số tiền đã được cộng lại vào công nợ của khách.').waitFor()
    assert.deepEqual(state.writes, [{ endpoint: `/api/payments/${paymentId}/reverse`, body: { reason: 'Nhập nhầm 500.000 thành 5.000.000' } }])
    await page.getByText(/Đã hủy ghi nhận lúc .* bởi Chủ cửa hàng\. Lý do: Nhập nhầm/).waitFor()
    assert.equal(await page.getByRole('button', { name: 'Hủy ghi nhận khoản thu' }).count(), 0)
    assert.equal(await page.getByRole('button', { name: 'In biên nhận' }).count(), 0)
    await shot('reverse-done')
    assert.deepEqual(state.errors, [])
    await context.close()
  },
  async 'a refusal is explained in Vietnamese and the payment stays'() {
    const { context, page } = await open({ refuse: true })
    await openPayment(page)
    await page.getByRole('button', { name: 'Hủy ghi nhận khoản thu' }).click()
    await page.getByLabel('Lý do hủy ghi nhận *').fill('Nhầm')
    await page.getByRole('button', { name: 'Hủy ghi nhận', exact: true }).click()
    await page.getByText('Đơn của khoản nợ này đã trả hoặc đổi hàng sau khi thu tiền nên không hủy ghi nhận được.').last().waitFor()
    await context.close()
  },
  async 'sales staff and payOS receipts have no reversal, but the receipt can be printed'() {
    const staff = await open({ role: 'SALES_STAFF', codes: owner.filter(code => code !== 'DEBT.ADJUST') })
    await openPayment(staff.page)
    assert.equal(await staff.page.getByRole('button', { name: 'Hủy ghi nhận khoản thu' }).count(), 0)
    await staff.page.getByRole('button', { name: 'In biên nhận' }).click()
    await staff.page.getByRole('heading', { name: 'Biên nhận thu nợ', exact: true }).waitFor()
    // The figure of that day, not today's debt of 2,015,000.
    assert.match(await staff.page.locator('.cash-receipt-print').textContent(), /Còn nợ sau thu: 1\.200\.000/)
    await staff.page.getByRole('button', { name: 'In biên nhận' }).last().click()
    assert.equal(await staff.page.evaluate(() => window.printed), 1)
    await staff.context.close()
    const online = await open({ payment: { ...paid, paymentMethod: 'PAYOS' } })
    await openPayment(online.page)
    assert.equal(await online.page.getByRole('button', { name: 'Hủy ghi nhận khoản thu' }).count(), 0)
    await online.context.close()
  },
  async 'the statement shows the period, adds up and prints'() {
    const { context, page, state, shot } = await open()
    await page.getByRole('button', { name: 'Đối chiếu công nợ' }).click()
    const paper = page.locator('.debt-statement-document').first()
    await paper.waitFor()
    const text = await paper.textContent()
    for (const part of ['BẢNG ĐỐI CHIẾU CÔNG NỢ', 'Nợ đầu kỳ', 'Mua nợ đơn OD-1, trả 3 kỳ', 'Lãi trả trễ tháng 12/2026', 'Trả nợ, phiếu PAY-0001 (Tiền mặt)', 'Nợ cuối kỳ', 'trễ 10 ngày', 'Khách hàng', 'Đại diện cửa hàng']) assert.ok(text.includes(part), part)
    await shot('statement')
    await page.getByRole('button', { name: 'Tháng trước' }).click()
    await page.waitForFunction(() => document.querySelectorAll('.debt-statement-document').length === 2)
    const [from, to] = state.statements.at(-1)
    assert.match(from, /-01$/)
    assert.equal(from.slice(0, 7), to.slice(0, 7))
    assert.ok(to < state.statements[0][0])
    await page.getByRole('button', { name: 'In bảng đối chiếu' }).click()
    assert.equal(await page.evaluate(() => window.printed), 1)
    await page.emulateMedia({ media: 'print' })
    assert.equal(await page.locator('body > .cash-receipt-print').isVisible(), true)
    assert.equal(await page.locator('#root').isVisible(), false)
    if (shots) await page.pdf({ path: path.join(shots, 'statement.pdf'), format: 'A4' })
    assert.deepEqual(state.errors, [])
    await context.close()
  },
  async 'the ledger marks a repayment that was taken back, and the page fits a phone'() {
    const { context, page } = await open({ width: 390 })
    await page.getByRole('tab', { name: 'Sổ cái' }).click()
    await page.getByText('Hủy ghi nhận khoản thu', { exact: true }).waitFor()
    assert.equal(await page.getByText('Đã hủy ghi nhận', { exact: true }).count(), 1)
    await page.getByRole('button', { name: 'Đối chiếu công nợ' }).click()
    await page.locator('.debt-statement-document').first().waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await context.close()
  },
}
let failed = 0
for (const [name, run] of Object.entries(tests)) {
  try { await run(); console.log(`ok   ${name}`) } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error.message.split('\n').slice(0, 6).join('\n     ')}`) }
}
await browser.close()
process.exit(failed ? 1 : 0)
