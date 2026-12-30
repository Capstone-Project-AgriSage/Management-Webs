import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Exercise the built UI against isolated fixtures. No real debt or policy is read or changed.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = 'https://debt-workspace.test'
const dist = path.resolve(process.env.UI_TEST_DIST || 'dist')
const at = '2026-12-08T03:00:00Z'
const allCodes = ['DEBT.READ', 'DEBT.READ_DASHBOARD', 'PAYMENTS.READ', 'DEBT_POLICY.READ', 'DEBT_POLICY.MANAGE', 'BANK_PAYMENTS.CONFIRM', 'BANK_PAYMENTS.REJECT', 'CROP_SEASONS.READ', 'CUSTOMERS.READ', 'PAYMENTS.RECEIVE_CASH', 'BANK_PAYMENTS.RECORD', 'DEBT.FOLLOW_UP', 'DEBT.MANUAL', 'DEBT.ROLLOVER', 'AUDIT.READ']
const labels = ['Tổng quan', 'Sổ nợ', 'Theo dõi nợ', 'Thu nợ']
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const policy = { monthlyInterestRate: 1, overdueMonthlyRate: 1.5, defaultFreeMonths: 0, overdueCreditBlockDays: 7, allowedMonths: [2, 3, 6, 9, 12], cutoffDay: 20, minimumPrincipal: 100000, installmentLimits: null, defaultGraceDays: 7, reminderOffsets: { n2: -7, n4: 7, n5: 30 }, staffRolloverLimit: 1, ownerReviewAfterRollovers: 2, onTimeSeasonsForLimitRaise: 3, maxCreditTermDays: null, maxTotalExtensionDays: 180, maxExtensionDaysPerRollover: null, creditSuspensionWarningDays: null, version: 1, isDefault: false, remindersStartDate: '2026-12-01' }
const customer = { principalOutstanding: 2000000, interestOutstanding: 0, overdueInterestOutstanding: 0, id: 'account', farmerProfileId: 'farmer', fullName: 'Nguyễn Văn An', phoneNumber: '0901234567', customerGroup: null, currentBalance: 2000000, overdueAmount: 500000, oldestDueDate: '2026-12-01' }
const season = { id: 'dx', code: 'DX-2026', name: 'Đông Xuân 2026–2027' }
const detailCustomer = { ...customer, id: 'farmer', customerCode: 'KH-001', status: 'ACTIVE', allowCreditPurchase: true, creditLimit: 20000000, reservedCredit: 0, availableCredit: 9795000, paymentTermDays: 30 }
const entry = { id: 'entry', entryNumber: 'DE-001', farmerProfileId: 'farmer', fullName: customer.fullName, phoneNumber: customer.phoneNumber, sourceType: 'MANUAL', originalAmount: 2000000, totalPaid: 0, outstandingAmount: 2000000, dueDate: '2026-12-01', isOverdue: true, overdueDays: 7, status: 'OPEN', createdAt: at, rolloverCount: 0, originalDueDate: '2026-12-01', originSeason: null, collectionSeason: null, dueState: 'OVERDUE', needsDecision: true }
const payment = (id, status, context = 'DEBT_REPAYMENT') => ({ id, farmerProfileId: 'farmer', payerFarmerProfileId: 'farmer', paymentNumber: `PT-${id.toUpperCase()}`, paymentContext: context, paymentMethod: id === 'pending' ? 'BANK_TRANSFER' : 'CASH', status, bankTransactionCode: id === 'pending' ? 'TEST-PENDING' : null, amount: 100000, payerName: customer.fullName, initiatedAt: at, confirmedAt: status === 'PAID' ? at : null, allocations: [], refunds: [] })

async function fixture({ codes = allCodes, role = 'STORE_OWNER', route = '/agent/debts', width = 1440, height = 1000, decisionRows = 1, alerts = [], collectionCount = 1, cashEntries = null, manualReview = false, duePromises = [] } = {}) {
  const context = await browser.newContext({ viewport: { width, height } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'debt-workspace-test'))
  const state = { conflictNext: false, requests: [], writes: [], errors: [], forbidden: [], policy: structuredClone(policy), payments: [payment('paid', 'PAID'), payment('pending', 'PENDING'), payment('order', 'PAID', 'ORDER_PAYMENT')] }
  await context.route(`${base}/**`, async r => {
    const pathname = new URL(r.request().url()).pathname
    const file = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html'
    await r.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/html', body: await readFile(path.join(dist, file)) })
  })
  await context.route('**/api/**', async r => {
    const req = r.request(), url = new URL(req.url()), endpoint = url.pathname, method = req.method()
    if (endpoint.includes('/realtime/')) return r.abort()
    const query = Object.fromEntries([...url.searchParams].map(([key, value]) => [key.toLowerCase(), value]))
    state.requests.push({ endpoint, query, method })
    const json = (data, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
    const required = endpoint === '/api/debt-policy' ? method === 'GET' ? 'DEBT_POLICY.READ' : 'DEBT_POLICY.MANAGE'
      : endpoint === '/api/debt-entries/dashboard' ? 'DEBT.READ_DASHBOARD'
      : endpoint.startsWith('/api/debt-') ? 'DEBT.READ'
      : endpoint === '/api/crop-seasons' ? 'CROP_SEASONS.READ'
      : endpoint.endsWith('/confirm') ? 'BANK_PAYMENTS.CONFIRM'
      : endpoint.startsWith('/api/payments') ? 'PAYMENTS.READ' : null
    if (required && !codes.includes(required)) { state.forbidden.push(endpoint); return json({ detail: 'Không có quyền' }, 403) }
    if (method !== 'GET') state.writes.push({ endpoint, method, body: req.postData() ? req.headers()['content-type']?.includes('application/json') ? req.postDataJSON() : '[multipart]' : null })
    if (endpoint === '/api/files/delivery-proofs') return json({ url: 'https://proof.test/debt.png' })
    if (manualReview && endpoint === '/api/crop-seasons') return json(paged([{ ...season, paymentDueDate: '2027-04-14', status: 'OPEN' }]))
    if (endpoint === '/api/reports/debt-by-season') {
      const page = Number(query.page || 1)
      const base = { status: 'OPEN', paymentDueDate: '2027-04-14', collection: { openEntryCount: 0, toCollectAmount: 0 } }
      const items = page === 1
        ? Array.from({ length: 100 }, (_, i) => ({ ...base, season: { id: 'other-' + i, name: 'Vụ ' + i } }))
        : [{ ...base, season, collection: { openEntryCount: 4, toCollectAmount: 16395000 } }]
      return json({ items, page, pageSize: 100, totalCount: 101, totalPages: 2 })
    }
    if (endpoint === '/api/debt-accounts/promises') {
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
      const lastFollowUp = { channel: 'PHONE_CALL', outcome: 'PROMISED', contactedAt: at, promisedDate: today, promiseStatus: 'WAITING', byName: 'Nhân viên bán hàng' }
      return json({ items: [{ ...customer, currentBalance: 4000000, lastFollowUp }], currentBalance: 4000000, totalCount: 1, overdueAmount: customer.overdueAmount })
    }
    if (endpoint === '/api/reports/debt-aging') return json({ rows: [{ ...customer, total: 26876000, notDue: 20250000, days1To30: 6626000, days31To60: 0, days61To90: 0, over90: 0 }], totals: { total: 26876000, notDue: 20250000, days1To30: 6626000, days31To60: 0, days61To90: 0, over90: 0 } })
    if (endpoint === '/api/reports/debt-collections') return json({ rows: [], totals: { collectedAmount: 300000, paymentCount: 2 } })
    if (endpoint === '/api/reports/debt-by-customer-group') return json({ rows: [] })
    if (endpoint === '/api/auth/me') return json({ id: 'staff', fullName: 'Kiểm thử công nợ', role, status: 'ACTIVE' })
    if (endpoint === '/api/me/permissions') return json({ permissions: codes })
    if (endpoint.endsWith('/unread-count')) return json({ count: 0 })
    if (endpoint === '/api/debt-entries/dashboard') return json({ totalOutstandingDebt: 26876000, totalOverdueDebt: 6626000, collectedToday: 100000, collectedThisMonth: 300000, customersWithDebt: 12, customersWithOverdueDebt: 3, topDebtors: [], recentDebtPayments: [], overdueDebts: [], currentSeason: season, currentSeasonOutstanding: 16395000, seasonBalances: [{ seasonId: season.id, name: season.name, amount: 16395000, entryCount: 4, overdue: 6626000, dueDate: '2027-04-14' }, { seasonId: null, name: 'Ngoài vụ mùa', amount: 10481000, entryCount: 8, overdue: 0, dueDate: null }], dueSoonAmount: 4205000, needsDecisionCount: Math.max(2, decisionRows), needsDecision: Array.from({ length: decisionRows }, (_, index) => ({ ...entry, id: index ? `entry-${index}` : entry.id, entryNumber: index ? `DE-00${index + 1}` : entry.entryNumber })), creditLimitAlertCount: alerts.length, creditLimitAlerts: alerts, followUp: { duePromises } })
    if (endpoint === '/api/debt/extension-requests') return json(query.debtentryid ? [] : [{
      id: 'request', debtEntryId: entry.id, entryNumber: entry.entryNumber, farmerProfileId: 'farmer', farmerName: customer.fullName,
      reasonCode: 'MAT_MUA', note: 'Xin gia hạn đến cuối vụ', status: 'PENDING', requestedAt: at, dueDate: entry.dueDate, outstandingAmount: entry.outstandingAmount,
    }])
    if (endpoint === '/api/debt-entries' && cashEntries) return json(paged(cashEntries))
    if (endpoint === '/api/debt-entries' && query.hasoutstanding === 'true' && query.pagesize === '100' && collectionCount === 1) {
      const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date())
      const lastFollowUp = { channel: 'PHONE_CALL', outcome: 'PROMISED', contactedAt: at, promisedDate: today, promiseStatus: 'WAITING', byName: 'Nhân viên bán hàng' }
      return json({ ...paged([{ ...entry, id: 'row' + query.page, lastFollowUp }]), page: Number(query.page), totalPages: 2, totalCount: 2 })
    }
    if (endpoint === '/api/debt-entries' && (query.duefrom || query.duestate === 'DUE_SOON')) return json(paged([{ ...entry, dueDate: query.duefrom || new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()), isOverdue: false, overdueDays: 0, collectionSeason: season }]))
    if (endpoint === '/api/debt-accounts/summary') return json({ count: 1, currentBalance: customer.currentBalance, overdueAmount: customer.overdueAmount })
    if (endpoint === '/api/debt-entries/summary') return json({ count: 1, originalAmount: 2000000, outstandingAmount: 2000000, totalPaid: 0, reducedAmount: 0, overdueAmount: query.duefrom || query.duestate ? 0 : 2000000 })
    if (endpoint === '/api/debt-accounts') return json(paged([customer]))
    if (endpoint === '/api/customers/farmer') return json(detailCustomer)
    if (endpoint === '/api/customers/farmer/debt') return json({ version: 1, id: 'account', farmerProfileId: 'farmer', currentBalance: 10205000, overdueAmount: 0, openEntryCount: 2, oldestDueDate: '2027-04-14', lastTransactionAt: at, groups: [
      { collectionSeason: season, dueDate: '2027-04-14', outstandingAmount: 6000000, entryCount: 1, dueState: 'NOT_DUE' },
      { collectionSeason: null, dueDate: '2027-05-01', outstandingAmount: 4205000, entryCount: 1, dueState: 'NOT_DUE' },
    ] })
    if (endpoint === '/api/debt-entries' && collectionCount > 1) {
      const size = Number(query.pagesize || 10), number = Number(query.page || 1)
      const items = Array.from({ length: collectionCount }, (_, i) => ({ ...entry, id: `entry-${i}`, entryNumber: `DE-${String(i).padStart(3, '0')}` }))
      return json({ items: items.slice((number - 1) * size, number * size), page: number, pageSize: size, totalCount: collectionCount, totalPages: Math.ceil(collectionCount / size) })
    }
    if (endpoint === '/api/debt-entries') return json(paged(query.extendedonly === 'true' ? [{ ...entry, rolloverCount: 2, isRolledOver: true, originalDueDate: '2026-12-01', dueDate: '2027-04-14', collectionSeason: season }] : [{ ...entry, originSeason: season, collectionSeason: season }]))
    if (endpoint === '/api/debt-entries/entry') return json({ ...entry, customer: detailCustomer, order: null, actions: [{ id: 'action', actionType: 'ROLLOVER', oldDueDate: '2026-12-01', newDueDate: '2027-04-14', reasonCode: 'MAT_MUA', reason: 'Gia hạn sau vụ mất mùa', actorName: 'Chủ cửa hàng', createdAt: at }], transactions: [], payments: [] })
    if (endpoint === '/api/audit-logs') return json(paged([{ id: 'policy-change', action: 'DEBT_POLICY_CHANGED', entityType: 'STORE_DEBT_POLICY', actorName: 'Chủ cửa hàng', occurredAt: at, reason: 'Cập nhật chính sách', oldValues: { maxExtensionDaysPerRollover: null }, newValues: { maxExtensionDaysPerRollover: 15 } }]))
    if (endpoint === '/api/debt-policy') {
      if (method === 'PUT' && state.conflictNext) { state.conflictNext = false; state.policy.version++; return json({ detail: 'The debt policy changed. Reload it before saving.' }, 409) }
      if (method === 'PUT') state.policy = { ...state.policy, ...req.postDataJSON(), version: state.policy.version + 1 }
      return json(state.policy)
    }
    if (endpoint === '/api/customers/farmer/debt/allocation-preview') {
      const amount = Number(query.amount)
      return json({ accountVersion: 1, principalBefore: 10205000, interestBefore: 0, overdueInterestBefore: 0, toOverdueInterest: 0,
        toPrincipal: amount, toInterest: 0, amount, allocations: [{ debtEntryId: entry.id, entryNumber: entry.entryNumber, dueDate: entry.dueDate, outstandingAmount: entry.outstandingAmount, allocatedAmount: amount }], unallocatedAmount: 0 })
    }
    if (endpoint === '/api/payments/summary') {
      const matches = state.payments.filter(p => (!query.status || p.status === query.status) && p.paymentContext === query.paymentcontext
        && (!query.fromdate || p.initiatedAt.slice(0, 10) >= query.fromdate) && (!query.todate || p.initiatedAt.slice(0, 10) <= query.todate)
        && (!query.confirmedfrom || p.confirmedAt?.slice(0, 10) >= query.confirmedfrom) && (!query.confirmedto || p.confirmedAt?.slice(0, 10) <= query.confirmedto))
      return json({ count: matches.length, amount: matches.reduce((sum, payment) => sum + payment.amount, 0) })
    }
    if (endpoint === '/api/payments') return json(paged(state.payments.filter(p => (!query.farmerprofileid || p.farmerProfileId === query.farmerprofileid) && (!query.paymentcontext || p.paymentContext === query.paymentcontext) && (!query.status || p.status === query.status) && (!query.paymentmethod || p.paymentMethod === query.paymentmethod) && (!query.search || p.paymentNumber.includes(query.search.toUpperCase())))))
    if (endpoint === '/api/payments/pending/confirm') { Object.assign(state.payments[1], { status: 'PAID', confirmedAt: at }); return json(state.payments[1]) }
    if (endpoint.startsWith('/api/payments/')) return json(state.payments.find(p => p.id === endpoint.split('/').at(-1)))
    return json(paged([]))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', error => state.errors.push(error.message))
  await page.goto(base + route)
  return { page, context, state }
}

const tab = (page, name) => page.getByRole('tablist', { name: 'Xem công nợ' }).getByRole('tab', { name, exact: true })
const assertClean = state => { assert.deepEqual(state.errors, []); assert.deepEqual(state.forbidden, []) }
try {
  if (!process.env.UI_CASH_ONLY) {
  // A manual debt is reviewed before any upload/post; opening debt needs evidence.
  for (const width of [1440, 390]) {
    const f = await fixture({ route: '/agent/debts/farmer', width, height: 720, manualReview: true })
    await f.page.getByRole('button', { name: 'Ghi nợ thủ công', exact: true }).click()
    const dialog = f.page.getByRole('dialog', { name: /Ghi nợ thủ công|Xem lại khoản nợ/ })
    if (process.env.UI_SCREENSHOT_DIR) {
      await dialog.getByLabel('Số tiền (đ) *', { exact: true }).waitFor()
      await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/manual-debt-form-${width}.png` })
    }
    if (width > 639) {
      const body = await dialog.locator('.manual-debt-body').evaluate(el => ({ client: el.clientHeight, scroll: el.scrollHeight }))
      assert.ok(body.scroll <= body.client + 1, `Manual entry must fit at 720px height: ${JSON.stringify(body)}`)
    }
    await dialog.getByLabel('Số tiền (đ) *', { exact: true }).fill('2000000')
    await dialog.getByLabel('Vụ mùa', { exact: true }).selectOption('dx')
    assert.equal(await dialog.getByLabel('Hạn trả', { exact: true }).inputValue(), '14/04/2027')
    await dialog.getByLabel('Ngày phát sinh nợ', { exact: true }).fill('01/01/2020')
    await dialog.getByLabel('Lý do *', { exact: true }).fill('Đối chiếu sổ nợ có chữ ký')
    await dialog.getByRole('button', { name: 'Xem lại', exact: true }).click()
    await dialog.getByRole('alert').filter({ hasText: 'bắt buộc có ảnh chứng từ' }).waitFor()
    assert.equal(f.state.writes.length, 0)
    await dialog.locator('input[type=file]').setInputFiles({ name: 'giay-no.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB1sAAAAASUVORK5CYII=', 'base64') })
    await dialog.getByRole('button', { name: 'Xem lại', exact: true }).click()
    await dialog.getByRole('button', { name: 'Xác nhận ghi nợ', exact: true }).waitFor()
    assert.equal(f.state.writes.length, 0, 'Review must not upload evidence or post debt')
    assert.match(await dialog.innerText(), /12[.,]205[.,]000/)
    if (process.env.UI_SCREENSHOT_DIR) await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/manual-debt-review-${width}.png` })
    await dialog.getByRole('button', { name: 'Quay lại chỉnh sửa', exact: true }).click()
    await dialog.getByLabel('Có tính lãi', { exact: true }).check()
    await dialog.getByLabel('Tính lãi từ ngày', { exact: true }).fill('01/01/2027')
    await dialog.getByLabel('Lãi suất (%/tháng) *', { exact: true }).fill('1')
    if (width > 639) {
      const body = await dialog.locator('.manual-debt-body').evaluate(el => ({ client: el.clientHeight, scroll: el.scrollHeight }))
      assert.ok(body.scroll <= body.client + 1, `Interest fields must fit at 720px height: ${JSON.stringify(body)}`)
    }
    await dialog.getByRole('button', { name: 'Xem lại', exact: true }).click()
    await dialog.getByRole('button', { name: 'Xác nhận ghi nợ', exact: true }).click()
    await dialog.waitFor({ state: 'hidden' })
    const write = f.state.writes.find(w => w.endpoint.endsWith('/manual-entries'))
    assert.equal(write.body.amount, 2000000)
    assert.equal(write.body.incurredOn, '2020-01-01')
    assert.equal(write.body.dueDate, '2027-04-14')
    assert.equal(write.body.proofFileUrl, 'https://proof.test/debt.png')
    assert.equal(write.body.expectedBalance, 10205000)
    assert.equal(write.body.chargeInterest, true)
    assert.equal(write.body.interestStartsOn, '2027-01-01')
    assert.equal(write.body.monthlyInterestRate, 1)
    assert.equal(f.state.writes.filter(w => w.endpoint.endsWith('/manual-entries')).length, 1)
    assertClean(f.state)
    await f.context.close()
  }
  {
    const f = await fixture({ route: '/agent/debts/farmer' })
    await f.page.getByRole('button', { name: 'Ghi nhận nhắc nợ', exact: true }).click()
    const dialog = f.page.getByRole('dialog', { name: /Ghi nhận nhắc nợ/ })
    await dialog.getByRole('button', { name: 'Zalo', exact: true }).click()
    assert.equal(await dialog.getByRole('button', { name: 'Zalo', exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await dialog.getByRole('link', { name: /Gọi khách/ }).getAttribute('href'), 'tel:0901234567')
    await dialog.getByLabel('Kết quả*', { exact: true }).selectOption('PROMISED')
    await dialog.locator('#follow-up-promised-date').waitFor()
    await dialog.locator('#follow-up-promised-amount').waitFor()
    await dialog.getByLabel('Kết quả*', { exact: true }).selectOption('NO_ANSWER')
    assert.equal(await dialog.locator('#follow-up-promised-date').count(), 0)
    assert.equal(f.state.writes.length, 0)
    assertClean(f.state)
    await f.context.close()
  }
  {
    const f = await fixture({ duePromises: [{ farmerProfileId: 'farmer', fullName: customer.fullName, phoneNumber: customer.phoneNumber, promisedDate: '2026-12-23', promisedAmount: 1000000, currentBalance: 10205000 }] })
    await f.page.getByRole('heading', { name: 'Khách đến hẹn cần theo dõi (1)', exact: true }).waitFor()
    assertClean(f.state)
    await f.context.close()
  }
  if (process.env.UI_MANUAL_REVIEW_ONLY) { console.log('Manual debt review, evidence, interest, responsive UI and reminder checks passed'); process.exitCode = 0 }
  else {
  const { page, context, state } = await fixture({ codes: [...allCodes, 'REPORTS.READ'] })
  const tabs = page.getByRole('tablist', { name: 'Xem công nợ' })
  await tabs.waitFor()
  assert.deepEqual(await tabs.getByRole('tab').allTextContents(), [...labels, 'Báo cáo'])
  assert.equal(await tab(page, 'Tổng quan').getAttribute('aria-selected'), 'true')
  await page.getByRole('region', { name: 'Cần quyết định' }).getByText(customer.fullName).waitFor()
  assert.equal(state.requests.some(r => r.endpoint === '/api/debt-policy'), false, 'Load policy only when opened')
  assert.equal(await page.getByRole('link', { name: 'Chính sách công nợ', exact: true }).count(), 0, 'Remove standalone sidebar item')

  const seasonSummary = page.getByRole('region', { name: 'Tổng nợ theo vụ mùa', exact: true })
  await seasonSummary.getByText('Đông Xuân 2026–2027', { exact: true }).last().waitFor()
  assert.match(await seasonSummary.innerText(), /16\.395\.000 đ/)
  assert.ok(state.requests.some(r => r.endpoint === '/api/reports/debt-by-season' && r.query.page === '2'), 'Include the 101st season')
  assert.match(await seasonSummary.innerText(), /10\.481\.000 đ/)
  const totals = page.getByRole('region', { name: 'Tổng hợp công nợ', exact: true })
  assert.match(await totals.innerText(), /26\.876\.000 đ/)
  if (process.env.UI_SCREENSHOT_DIR) {
    await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true })
    await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-overview.png` })
  }
  await page.getByRole('button', { name: 'Xem tất cả 2 khoản' }).click()
  await page.getByRole('table').getByText(entry.entryNumber).waitFor()
  assert.equal(await tab(page, 'Sổ nợ').getAttribute('aria-selected'), 'true')
  assert.equal(state.requests.filter(r => r.endpoint === '/api/debt-entries' && r.query.status !== 'DISPUTED').at(-1).query.needsdecision, 'true')
  const advanced = page.locator('#debt-more')
  assert.equal(await page.getByRole('button', { name: /^Cần quyết định/ }).getAttribute('aria-pressed'), 'true')
  assert.equal(await advanced.isVisible(), false)
  await page.getByRole('button', { name: 'Lọc thêm', exact: true }).click()
  assert.equal(await advanced.isVisible(), true)
  await page.getByRole('button', { name: 'Thu gọn', exact: true }).click()
  assert.equal(await advanced.isVisible(), false)
  await page.getByRole('button', { name: 'Lọc thêm' }).click()
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  assert.equal(await advanced.isVisible(), false)
  await page.getByRole('button', { name: 'Lọc thêm', exact: true }).waitFor()
  const lastEntries = () => state.requests.filter(r => r.endpoint === '/api/debt-entries').at(-1).query
  const owed = page.getByRole('combobox', { name: 'Trạng thái', exact: true })
  assert.equal(await owed.inputValue(), 'owed', 'The debt list opens on debts still owed')
  await page.waitForTimeout(300)
  assert.equal(lastEntries().hasoutstanding, 'true')
  await page.getByRole('button', { name: 'Lọc thêm', exact: true }).click()
  await owed.selectOption('PAID')
  await page.waitForTimeout(300)
  assert.equal(await owed.inputValue(), 'PAID', 'Paid debts are not hidden by the default')
  assert.equal(lastEntries().status, 'PAID')
  assert.equal(lastEntries().hasoutstanding, undefined)
  await page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
  assert.equal(await owed.inputValue(), 'owed')
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    if (width === 390) await page.getByRole('list', { name: 'Khoản nợ của khách hàng' }).getByText(customer.fullName).waitFor()
    else await page.getByRole('table').getByText(entry.entryNumber).waitFor()
    if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-entries-${width}.png` })
  }
  await page.getByRole('button', { name: 'Khách hàng', exact: true }).click()
  await page.getByRole('table').getByText(customer.fullName).waitFor()
  assert.equal(await page.getByRole('region', { name: 'Cần quyết định' }).count(), 0)
  console.log('PASS five-tab order, overview, decisions shortcut and customer accounts')

  const checkCards = async title => {
    const cards = page.getByRole('region', { name: title, exact: true })
    await cards.locator('[aria-busy=false]').waitFor()
    assert.equal(await cards.locator('.agrisage-kpi-card').count(), 4)
    return cards
  }
  const accountCards = await checkCards('Tổng hợp công nợ khách hàng')
  assert.match(await accountCards.innerText(), /1\.500\.000 đ/)
  const capture = async name => {
    if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ animations: 'disabled', path: `${process.env.UI_SCREENSHOT_DIR}/debt-${name}.png` })
  }
  await tab(page, 'Theo dõi nợ').click()
  await page.getByRole('button', { name: 'Thao tác DE-001' }).waitFor()
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Việc cần theo dõi' }).selectOption('extension')
  await page.getByText('Xin gia hạn đến cuối vụ').waitFor()
  await checkCards('Tổng hợp công nợ cần xử lý')
  await capture('review')
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Việc cần theo dõi' }).selectOption('dispute')
  await page.getByRole('button', { name: 'Thao tác DE-001' }).waitFor()
  assert.equal(state.requests.filter(r => r.endpoint === '/api/debt-entries').at(-1).query.status, 'DISPUTED')
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Việc cần theo dõi' }).selectOption('week')
  await page.getByRole('button', { name: 'Thao tác DE-001' }).waitFor()
  await checkCards('Tổng hợp lịch thu nợ')
  await capture('schedule')
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Việc cần theo dõi' }).selectOption('day')
  await page.getByRole('button', { name: 'Thao tác DE-001' }).waitFor()
  const dueQuery = state.requests.filter(r => r.endpoint === '/api/debt-entries').at(-1).query
  assert.ok(dueQuery.duefrom && dueQuery.duefrom === dueQuery.dueto)
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Việc cần theo dõi' }).selectOption('promised')
  await page.getByRole('list').getByText('4.000.000 đ', { exact: true }).waitFor()
  assert.equal(await page.getByText(customer.fullName, { exact: true }).count(), 1)
  await capture('promises')
  await page.setViewportSize({ width: 390, height: 900 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await capture('schedule-mobile')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('button', { name: `Thao tác ${customer.fullName}` }).click()
  await page.getByRole('menuitem', { name: 'Lịch sử nhắc nợ' }).click()
  await page.getByRole('dialog').getByRole('tab', { name: 'Nhắc nợ', selected: true }).waitFor()
  await page.getByRole('dialog').getByRole('button', { name: 'Đóng', exact: true }).click()
  await tab(page, 'Thu nợ').click()
  await page.getByRole('button', { name: 'Thao tác thanh toán PT-PENDING' }).waitFor()
  await checkCards('Tổng hợp chuyển khoản chờ duyệt')
  await page.getByRole('button', { name: '+ Thu nợ', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Thu nợ', exact: true })
  await picker.getByRole('searchbox').fill(customer.phoneNumber)
  await picker.getByRole('button', { name: 'Tiền mặt', exact: true }).waitFor()
  assert.equal(state.requests.filter(r => r.endpoint === '/api/debt-accounts').at(-1).query.search, customer.phoneNumber)
  await picker.getByText(/Trong đó quá hạn 500.000/).waitFor()
  await picker.getByRole('group', { name: /Nguyễn Văn An 0901234567/ }).waitFor()
  await picker.getByRole('button', { name: 'Đóng', exact: true }).click()
  await capture('transfers')
  assert.equal(await page.getByText('Xem dữ liệu mẫu').count(), 0, 'No sample receipts beside real ones')
  console.log('PASS review queues, due dates, customer promises across pages and no sample transfers')
  await page.getByRole('button', { name: 'Thao tác thanh toán PT-PENDING' }).click()
  await page.getByRole('menuitem', { name: 'Xác nhận đã nhận' }).click()
  await page.getByRole('button', { name: 'Xác nhận chuyển khoản', exact: true }).click()
  await page.getByRole('button', { name: 'Xác nhận đã nhận tiền', exact: true }).click()
  if (await page.getByRole('button', { name: 'Đóng', exact: true }).count()) await page.getByRole('button', { name: 'Đóng', exact: true }).last().click()
  await page.getByText('Không có phiếu chuyển khoản chờ duyệt phù hợp.').waitFor()
  await page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Xem thu nợ' }).selectOption('history')
  await page.getByRole('table').getByText('PT-PAID', { exact: true }).waitFor()
  await page.getByRole('table').getByText('PT-PENDING', { exact: true }).waitFor()
  await checkCards('Tổng hợp lịch sử thu nợ')
  await capture('history')
  assert.equal(await page.getByRole('table').getByText('PT-ORDER', { exact: true }).count(), 0)
  assert.equal(await page.getByRole('combobox', { name: 'Mục đích thanh toán', exact: true }).count(), 0)
  const historyRequest = state.requests.filter(r => r.endpoint === '/api/payments').at(-1)
  assert.equal(historyRequest.query.paymentcontext, 'DEBT_REPAYMENT')
  assert.equal(historyRequest.query.status, 'PAID')
  await page.getByRole('button', { name: 'Thao tác phiếu PT-PAID' }).click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết', exact: true }).click()
  const paymentDialog = page.getByRole('dialog')
  await paymentDialog.getByRole('heading', { name: 'Phiếu thanh toán PT-PAID' }).waitFor()
  await paymentDialog.getByRole('button', { name: 'Đóng', exact: true }).last().click()
  console.log('PASS transfer approval and debt-only payment history with payment details')

  assert.equal(await page.getByRole('heading', { name: 'Quản lý công nợ', exact: true }).count(), 0)
  const policyBackgroundUrl = page.url()
  await page.getByRole('button', { name: 'Cấu hình công nợ', exact: true }).click()
  await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).waitFor()
  assert.equal(new URL(page.url()).searchParams.get('tab'), new URL(policyBackgroundUrl).searchParams.get('tab'))
  const tabInPolicy = name => page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).getByRole('tab', { name, exact: true }).click()
  const grace = page.getByLabel('Ân hạn sau thu hoạch', { exact: true })
  await grace.fill('12')
  await tabInPolicy('Nhắc nợ và quá hạn')
  await tabInPolicy('Chính sách trả nợ')
  assert.equal(await grace.inputValue(), '12', 'Preserve unsaved policy across tabs')
  await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).getByRole('button', { name: 'Đóng', exact: true }).click()
  await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click()
  await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).waitFor({ state: 'hidden' })
  await tab(page, 'Sổ nợ').click()
  await page.getByRole('button', { name: 'Cấu hình công nợ', exact: true }).click()
  await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await tab(page, 'Sổ nợ').getAttribute('aria-selected'), 'true')
  await page.getByRole('button', { name: 'Cấu hình công nợ', exact: true }).click()
  assert.equal(await grace.inputValue(), '7', 'Confirmed discard restores the saved policy')
  await grace.fill('-1')
  const beforeInvalid = state.writes.length
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByText('Số ngày nguyên từ 0 đến 365.', { exact: true }).waitFor()
  assert.equal(state.writes.length, beforeInvalid)
  await grace.fill('12')
  await page.locator('#policy-reason').fill('Cập nhật kỳ hạn')
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByText('Đã lưu chính sách công nợ', { exact: true }).waitFor()
  assert.equal(state.policy.defaultGraceDays, 12)
  assert.deepEqual(state.policy.allowedMonths, [2, 3, 6, 9, 12])
  assert.equal(state.policy.cutoffDay, 20)
  assert.equal(state.policy.minimumPrincipal, 100000)
  assert.equal(state.writes.at(-1).body.version, 1)
  const extension = page.getByLabel('Số ngày gia hạn tối đa mỗi lần', { exact: true })
  const creditWarning = page.getByLabel('Cảnh báo tạm ngừng mua chịu sau', { exact: true })
  await tabInPolicy('Gia hạn')
  await page.locator('#policy-panel-extensions summary').click()
  await extension.fill('0')
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByText('Để trống để không áp dụng, hoặc nhập từ 1 đến 1095 ngày.', { exact: true }).waitFor()
  await extension.fill('15')
  await tabInPolicy('Nhắc nợ và quá hạn')
  await page.locator('#policy-panel-reminders summary').click()
  await creditWarning.fill('366')
  await tabInPolicy('Gia hạn')
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByText('Để trống để không áp dụng, hoặc nhập từ 1 đến 365 ngày.', { exact: true }).waitFor()
  await page.locator('#policy-reason').fill('Cập nhật cảnh báo')
  await creditWarning.fill('15')
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).waitFor({ state: 'hidden' })
  assert.equal(await page.locator('#policy-reason').count(), 0)
  assert.equal(state.policy.maxExtensionDaysPerRollover, 15)
  assert.equal(state.policy.creditSuspensionWarningDays, 15)
  await tabInPolicy('Nhắc nợ và quá hạn')
  assert.equal(await page.getByText('Chuyển chủ cửa hàng xử lý sau 15 ngày quá hạn.', { exact: true }).count(), 1)
  await tabInPolicy('Gia hạn')
  await extension.fill('20')
  await page.getByRole('button', { name: 'Hủy thay đổi', exact: true }).click()
  assert.equal(await extension.inputValue(), '15')
  state.conflictNext = true
  await extension.fill('25')
  await page.locator('#policy-reason').fill('Kiểm tra xung đột phiên bản')
  await page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).click()
  await page.getByText('Chính sách vừa được người khác sửa. Đã tải lại bản mới, hãy kiểm tra rồi lưu lại.', { exact: true }).waitFor()
  await page.waitForFunction(() => document.querySelector('#policy-maxExtensionDaysPerRollover').value === '15')
  await page.getByRole('button', { name: 'Lịch sử thay đổi cấu hình', exact: true }).click()
  await page.getByText('Lý do: Cập nhật chính sách', { exact: true }).waitFor()
  assert.equal(state.requests.filter(r => r.endpoint === '/api/audit-logs').at(-1).query.action, 'DEBT_POLICY_CHANGED')
  assert.equal(state.requests.filter(r => r.endpoint === '/api/audit-logs').at(-1).query.entitytype, 'STORE_DEBT_POLICY')

  assert.equal(await page.getByRole('banner').getByRole('heading', { name: 'Công nợ', exact: true }).count(), 1)
  await page.reload()
  await grace.waitFor()
  await page.getByRole('heading', { name: 'Cấu hình công nợ', exact: true }).waitFor()
  assert.equal(await grace.inputValue(), '12')
  if (process.env.UI_SCREENSHOT_DIR) {
    await mkdir(process.env.UI_SCREENSHOT_DIR, { recursive: true })
    await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-policy-desktop.png`, fullPage: true })
  }
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'No horizontal page overflow')
    assert.equal(await page.getByRole('dialog', { name: 'Cấu hình công nợ', exact: true }).getByRole('button', { name: 'Đóng', exact: true }).isVisible(), true)
    if (process.env.UI_SCREENSHOT_DIR) await page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-policy-${width}.png`, fullPage: true })
  }
  assertClean(state)
  await context.close()
  console.log('PASS policy validation, save/version, draft retention, URL reload and desktop/mobile layout')

  for (const role of ['STORE_OWNER', 'SALES_STAFF']) {
    const f = await fixture({ role, codes: ['DEBT_POLICY.READ'], route: '/agent/debt-policy' })
    await f.page.getByLabel('Ân hạn sau thu hoạch', { exact: true }).waitFor()
    assert.equal(new URL(f.page.url()).pathname, role === 'SALES_STAFF' ? '/sales/debts' : '/agent/debts')
    assert.equal(new URL(f.page.url()).searchParams.get('tab'), 'policy')
    assert.equal(await f.page.getByRole('tablist', { name: 'Xem công nợ' }).count(), 0)
    assert.equal(await f.page.getByRole('tab').count(), 4)
    assert.equal(await f.page.getByLabel('Ân hạn sau thu hoạch', { exact: true }).isDisabled(), true)
    assert.equal(await f.page.getByRole('button', { name: 'Lưu cấu hình', exact: true }).count(), 0)
    assert.ok(!f.state.requests.some(r => r.endpoint.startsWith('/api/debt-entries') || r.endpoint === '/api/debt-accounts' || r.endpoint === '/api/payments'))
    assert.equal(await f.page.getByRole('link', { name: 'Công nợ', exact: true }).count(), 1)
    assertClean(f.state)
    await f.context.close()
  }
  console.log('PASS legacy policy redirect, policy-only access and staff read-only permissions')

  const debt = await fixture({ codes: ['DEBT.READ'], route: '/agent/debts?tab=policy' })
  await tab(debt.page, 'Tổng quan').waitFor()
  assert.equal(await tab(debt.page, 'Chính sách công nợ').count(), 0)
  assert.equal(await tab(debt.page, 'Thu nợ').count(), 0)
  assert.equal(debt.state.requests.some(r => r.endpoint === '/api/debt-policy' || r.endpoint === '/api/payments'), false)
  assertClean(debt.state)
  await debt.context.close()
  const payments = await fixture({ codes: ['PAYMENTS.READ'], route: '/sales/debts', role: 'SALES_STAFF' })
  await tab(payments.page, 'Thu nợ').waitFor()
  assert.equal(await payments.page.getByRole('tab').count(), 1)
  await payments.page.getByRole('group', { name: 'Tìm kiếm và bộ lọc' }).getByRole('combobox', { name: 'Xem thu nợ' }).selectOption('history')
  await payments.page.getByRole('table').getByText('PT-PAID', { exact: true }).waitFor()
  assertClean(payments.state)
  await payments.context.close()
  const denied = await fixture({ codes: [] })
  await denied.page.getByRole('alert').filter({ hasText: 'Không có quyền truy cập' }).waitFor()
  assert.equal(await denied.page.getByRole('tablist', { name: 'Xem công nợ' }).count(), 0)
  assertClean(denied.state)
  await denied.context.close()
  console.log('PASS independent debt/payment/policy tab permissions and denied workspace access')

  const reports = await fixture({ route: '/agent/debts/reports', codes: [...allCodes, 'REPORTS.READ'] })
  const ageTitle = reports.page.getByText('Cơ cấu dư nợ theo tuổi nợ', { exact: true })
  await ageTitle.waitFor()
  assert.equal(new URL(reports.page.url()).pathname, '/agent/debts')
  assert.equal(await tab(reports.page, 'Báo cáo').getAttribute('aria-selected'), 'true')
  const reportChoice = reports.page.getByRole('group', { name: 'Chọn báo cáo công nợ' })
  await reportChoice.getByRole('button', { name: 'Thu hồi nợ' }).click()
  await ageTitle.waitFor({ state: 'hidden' })
  await reports.page.getByText('Biến động thu hồi nợ', { exact: true }).waitFor()
  await reportChoice.getByRole('button', { name: 'Tuổi nợ' }).click()
  await reports.page.getByText('6.626.000 đ', { exact: true }).last().waitFor()
  assert.match(await reports.page.locator('.dr-ring').evaluate(el => getComputedStyle(el).backgroundImage), /conic-gradient/)
  if (process.env.UI_SCREENSHOT_DIR) await reports.page.screenshot({ animations: 'disabled', path: `${process.env.UI_SCREENSHOT_DIR}/debt-integrated.png` })
  await tab(reports.page, 'Tổng quan').click()
  await reports.page.getByRole('button', { name: /yêu cầu gia hạn chờ duyệt/ }).click()
  await reports.page.getByText('Xin gia hạn đến cuối vụ').waitFor()
  assert.equal(await tab(reports.page, 'Theo dõi nợ').getAttribute('aria-selected'), 'true')
  assertClean(reports.state)
  await reports.context.close()
  console.log('PASS legacy report URL opens the report tab with switchable reports')

  const detail = await fixture({ route: '/agent/debts?tab=accounts' })
  const p = detail.page
  assert.equal(await p.getByRole('region', { name: 'Tổng hợp công nợ' }).count(), 0)
  if (process.env.UI_SCREENSHOT_DIR) await p.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-accounts-desktop.png`, fullPage: true })
  await p.getByRole('button', { name: `Thao tác công nợ ${customer.fullName}`, exact: true }).click()
  await p.getByRole('menuitem', { name: 'Xem chi tiết công nợ', exact: true }).click()
  const customerDialog = p.getByRole('dialog', { name: 'Chi tiết công nợ', exact: true })
  await customerDialog.getByRole('heading', { name: customer.fullName, exact: true }).waitFor()
  const customerTotals = customerDialog.getByRole('region', { name: 'Tổng hợp công nợ khách hàng', exact: true })
  await customerTotals.getByText('10.205.000 đ', { exact: true }).waitFor()
  assert.match(await customerTotals.innerText(), /10\.205\.000 đ[\s\S]*20\.000\.000 đ[\s\S]*9\.795\.000 đ/)
  const customerSeason = customerDialog.getByRole('region', { name: 'Công nợ của khách trong vụ hiện tại', exact: true })
  assert.match(await customerSeason.innerText(), /6\.000\.000 đ/)
  assert.doesNotMatch(await customerSeason.innerText(), /16\.395\.000/)
  assert.equal(await customerDialog.getByRole('list', { name: 'Khoản nợ của khách hàng' }).count(), 1, 'Compact entries avoid a wide table in the customer dialog')
  if (process.env.UI_SCREENSHOT_DIR) await p.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/customer-debt-desktop.png`, fullPage: true })
  await customerDialog.getByRole('tab', { name: 'Lịch sử thanh toán', exact: true }).click()
  await customerDialog.getByRole('table').getByText('PT-PAID', { exact: true }).waitFor()
  const customerPaymentQuery = detail.state.requests.filter(r => r.endpoint === '/api/payments').at(-1).query
  assert.equal(customerPaymentQuery.farmerprofileid, 'farmer')
  assert.equal(customerPaymentQuery.paymentcontext, 'DEBT_REPAYMENT')
  await customerDialog.getByRole('tab', { name: 'Lịch sử gia hạn', exact: true }).click()
  await customerDialog.getByText('Đã gia hạn 2 lần', { exact: false }).waitFor()
  assert.equal(detail.state.requests.filter(r => r.endpoint === '/api/debt-entries').at(-1).query.extendedonly, 'true')
  await customerDialog.getByRole('button', { name: `Thao tác khoản nợ ${entry.entryNumber}`, exact: true }).click()
  await p.getByRole('menuitem', { name: 'Xem chi tiết và xử lý', exact: true }).click()
  await p.getByText('Gia hạn sau vụ mất mùa', { exact: true }).waitFor()
  await p.getByRole('dialog').last().getByRole('button', { name: 'Đóng', exact: true }).click()
  await customerDialog.getByRole('tab', { name: 'Khoản nợ', exact: true }).click()
  for (const width of [390, 320]) {
    await p.setViewportSize({ width, height: 900 })
    assert.ok(await customerDialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Customer detail must fit mobile')
    const footer = await customerDialog.locator('.customer-debt-actions').boundingBox()
    assert.ok(footer && footer.y + footer.height <= 900, 'Debt actions stay visible inside the mobile dialog')
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    if (process.env.UI_SCREENSHOT_DIR) await p.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/customer-debt-${width}.png`, fullPage: true })
  }
  await customerDialog.getByRole('button', { name: 'Đóng', exact: true }).click()
  assert.equal(new URL(p.url()).searchParams.get('tab'), 'accounts', 'Closing customer detail retains the selected list tab')
  assertClean(detail.state)
  await detail.context.close()
  console.log('PASS real season figures, customer credit/season summaries, scoped payments, rollover history, row actions and mobile detail')

  const warning = await fixture({ decisionRows: 4 })
  const decisions = warning.page.getByRole('region', { name: 'Cần quyết định', exact: true })
  const limits = warning.page.getByRole('region', { name: 'Khách sắp hết hạn mức', exact: true })
  await decisions.getByRole('listitem').nth(3).waitFor()
  assert.equal(await limits.count(), 0, 'No alert panel for customers below the threshold')
  const left = await decisions.boundingBox(), parent = await warning.page.locator('.debt-alert-panels').boundingBox()
  assert.ok(left.height <= 322, 'Dashboard panel stays compact')
  assert.ok(Math.abs(left.width - parent.width) <= 1, 'Decisions fill the space without an empty credit-limit panel')
  const scroll = await decisions.getByRole('list', { name: 'Khoản nợ cần quyết định' }).evaluate(el => ({ height: el.clientHeight, scroll: el.scrollHeight }))
  assert.ok(scroll.scroll > scroll.height, 'Long decision lists scroll within the card')
  await decisions.getByRole('list', { name: 'Khoản nợ cần quyết định' }).evaluate(el => { el.scrollTop = el.scrollHeight })
  assert.equal(await decisions.getByRole('button', { name: 'Thao tác khoản nợ DE-004', exact: true }).isVisible(), true)
  await decisions.getByRole('list', { name: 'Khoản nợ cần quyết định' }).evaluate(el => { el.scrollTop = 0 })
  assert.equal(await decisions.getByText('Cần quyết định', { exact: true }).count(), 1, 'Do not repeat the panel badge on every row')
  if (process.env.UI_SCREENSHOT_DIR) await warning.page.locator('.debt-alert-panels').screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-alerts-desktop.png` })
  await warning.page.setViewportSize({ width: 390, height: 900 })
  assert.ok(await warning.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  if (process.env.UI_SCREENSHOT_DIR) await warning.page.locator('.debt-alert-panels').screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/debt-alerts-390.png` })
  assertClean(warning.state)
  await warning.context.close()
  const credit = await fixture({ alerts: [{ farmerProfileId: 'farmer', fullName: 'Khách gần hết hạn mức', phoneNumber: '0901234567', creditLimit: 20000000, usedCredit: 19000000, availableCredit: 1000000, state: 'NEAR_LIMIT' }] })
  const creditPanel = credit.page.getByRole('region', { name: 'Khách sắp hết hạn mức', exact: true })
  await creditPanel.getByRole('progressbar').waitFor()
  assert.equal(await creditPanel.getByRole('progressbar').getAttribute('aria-valuenow'), '95')
  assert.match(await creditPanel.innerText(), /19\.000\.000 đ[\s\S]*1\.000\.000 đ/)
  assert.equal(await creditPanel.getByRole('button', { name: 'Thao tác hạn mức Khách gần hết hạn mức', exact: true }).count(), 1)
  assertClean(credit.state)
  await credit.context.close()
  console.log('PASS compact decision layout, independent empty-state height, mobile panels and credit-limit progress/actions')
  }
  }
  if (!process.env.UI_MANUAL_REVIEW_ONLY) {
  for (const failPage of [1, 2, 'duplicate', 'missing']) {
    const f = await fixture({ route: '/agent/debts/farmer' })
    let fail = true
    await f.context.route('**/api/payments?**', async route => {
      const params = new URL(route.request().url()).searchParams
      const q = Object.fromEntries([...params].map(([k,v]) => [k.toLowerCase(),v]))
      if (q.status !== 'PENDING') return route.fallback()
      if (fail && Number(q.page || 1) === failPage) return route.fulfill({ status: 503, json: { detail: 'Unavailable' } })
      const page = Number(q.page || 1)
      return route.fulfill({ json: { items: [{ ...payment('pending', 'PENDING'), id: fail && failPage === 'duplicate' ? 'duplicate' : 'pending-' + page }], page, pageSize: 1, totalCount: fail && failPage === 'missing' ? 3 : 2, totalPages: 2 } })
    })
    await f.page.reload()
    const retry = f.page.getByRole('alert').filter({ hasText: 'Chưa xác minh được phiếu chờ' })
    await retry.waitFor()
    const bank = f.page.getByRole('button', { name: 'Ghi nhận chuyển khoản', exact: true })
    assert.ok(await bank.isDisabled())
    fail = false
    await retry.getByRole('button', { name: 'Thử lại' }).click()
    await f.page.getByText('2 phiếu chuyển khoản chờ xác nhận').waitFor()
    assert.ok(await bank.isEnabled())
    await f.context.close()
  }
  console.log('PASS pending transfer page failure, missing or duplicate rows block recording until successful retry')
  const cash = await fixture({ route: '/agent/debts/farmer', collectionCount: 101 })
  let previewMode = 'hold', releasePreview
  let previewStarted
  let started = new Promise(resolve => { previewStarted = resolve })
  await cash.context.route('**/allocation-preview?**', async route => {
    previewStarted()
    if (previewMode === 'hold') await new Promise(resolve => { releasePreview = resolve })
    if (previewMode === 'error') return route.fulfill({ status: 503, json: { detail: 'Preview unavailable' } })
    const params = new URL(route.request().url()).searchParams
    const amount = Number(params.get('amount')), ids = params.getAll('entryIds'), parts = params.getAll('parts').map(Number)
    const allocations = ids.length ? ids.map((id, i) => ({ debtEntryId: previewMode === 'wrongIds' ? `wrong-${i}` : id, entryNumber: id, dueDate: entry.dueDate, outstandingAmount: 2000000, allocatedAmount: parts[i] }))
      : [{ debtEntryId: 'entry-0', entryNumber: 'DE-000', dueDate: entry.dueDate, outstandingAmount: 2000000, allocatedAmount: amount }]
    return route.fulfill({ json: { accountVersion: 1, principalBefore: 10205000, interestBefore: 0, overdueInterestBefore: 0, toOverdueInterest: 0, toPrincipal: previewMode === 'splitError' ? amount - 1 : amount, toInterest: 0, amount, allocations, unallocatedAmount: previewMode === 'mismatch' ? 1 : 0 } })
  })
  await cash.page.getByRole('button', { name: 'Thu tiền mặt', exact: true }).click()
  const modal = cash.page.getByRole('dialog'), confirm = modal.getByRole('button', { name: /^Thu [\d.]+ đ$/ })
  const amount = modal.getByRole('textbox', { name: /Số tiền thu/ })
  await amount.fill('100000')
  await started
  assert.equal(await confirm.isEnabled(), false, 'Pending allocation cannot be submitted')
  previewMode = 'error'; releasePreview()
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).waitFor()
  assert.equal(await confirm.isEnabled(), false, 'Failed allocation cannot be submitted')
  previewMode = 'mismatch'
  const mismatchResponse = cash.page.waitForResponse(response => response.url().includes('/allocation-preview?'))
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await mismatchResponse
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).waitFor()
  assert.equal(await confirm.isEnabled(), false, 'Unallocated money cannot be submitted')
  previewMode = 'splitError'
  const splitResponse = cash.page.waitForResponse(response => response.url().includes('/allocation-preview?'))
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await splitResponse
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).waitFor()
  assert.equal(await confirm.isEnabled(), false, 'A one-dong gap in the interest/principal split must block submission')
  previewMode = 'ok'
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await confirm.waitFor()
  await cash.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Thu [\d.]+ đ$/.test(b.textContent) && !b.disabled))
  assert.equal(await confirm.isEnabled(), true, 'Matching preview enables collection')
  await amount.fill('200000')
  assert.equal(await confirm.isEnabled(), false, 'Changed amount immediately invalidates the earlier preview')
  await modal.getByRole('tab', { name: 'Chọn khoản nợ', exact: true }).click()
  await modal.getByText('DE-100', { exact: true }).waitFor()
  assert.ok(cash.state.requests.some(r => r.endpoint === '/api/debt-entries' && r.query.page === '2'), 'Manual collection loads page 2')
  previewMode = 'wrongIds'
  await modal.getByRole('textbox', { name: 'Số tiền trả cho DE-000', exact: true }).fill('10000')
  await modal.getByRole('textbox', { name: 'Số tiền trả cho DE-100', exact: true }).fill('20000')
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).waitFor()
  assert.equal(await confirm.isEnabled(), false, 'The right total for different debt IDs cannot be collected')
  previewMode = 'ok'
  await modal.getByRole('button', { name: 'Thử lại', exact: true }).click()
  await cash.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => /^Thu [\d.]+ đ$/.test(b.textContent) && !b.disabled))
  assert.equal(cash.state.writes.length, 0, 'Preview/pagination checks never post cash')
  assertClean(cash.state)
  await cash.context.close()
  console.log('PASS cash collection blocks pending/error/mismatched/stale previews and includes debt 101 without posting money')

  const early = { ...entry, id: 'early', entryNumber: 'DE-20261128-0003', dueDate: '2027-04-14', outstandingAmount: 6350000, overdueDays: 12,
    interest: { planType: 'SEASON_END', installmentNumber: 1, installmentCount: 1, principalOutstanding: 6000000, interestOutstanding: 300000, overdueInterestOutstanding: 50000 } }
  const late = { ...entry, id: 'late', entryNumber: 'DE-20261128-0004', dueDate: '2027-09-14', outstandingAmount: 3855000, isOverdue: false, overdueDays: 0 }
  for (const width of [1440, 390]) {
    const f = await fixture({ route: '/agent/debts/farmer', width, cashEntries: [late, early] })
    let posts = 0
    await f.context.route('**/allocation-preview?**', async route => {
      const params = new URL(route.request().url()).searchParams, amount = Number(params.get('amount'))
      let left = amount
      const allocations = [early, late].flatMap(e => {
        const allocatedAmount = Math.min(left, e.outstandingAmount); left -= allocatedAmount
        return allocatedAmount ? [{ debtEntryId: e.id, entryNumber: e.entryNumber, dueDate: e.dueDate, outstandingAmount: e.outstandingAmount, allocatedAmount }] : []
      })
      await route.fulfill({ json: { accountVersion: 1, principalBefore: 9855000, interestBefore: 300000, overdueInterestBefore: 50000, toOverdueInterest: Math.min(Math.max(amount - 300000, 0), 50000), toInterest: Math.min(amount, 350000), toPrincipal: Math.max(amount - 350000, 0), amount, allocations, unallocatedAmount: left } })
    })
    await f.context.route('**/prepay-preview?**', route => route.fulfill({ json: { toPrincipal: 100000, toInterest: 0, remainingPrincipal: 6250000, remainingInterest: 0, remainingTotal: 6250000, upcomingInterestAfter: 0, interestSaved: 0 } }))
    await f.page.getByRole('button', { name: 'Thu tiền mặt', exact: true }).click()
    const dialog = f.page.getByRole('dialog'), input = dialog.getByRole('textbox', { name: /Số tiền thu/ })
    await input.fill('7000000')
    assert.equal(await input.inputValue(), '7.000.000')
    await dialog.getByRole('button', { name: 'Thu 7.000.000 đ', exact: true }).waitFor({ state: 'visible' })
    await f.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Thu 7.000.000 đ' && !b.disabled))
    assert.match(await dialog.getByText('Còn nợ sau thu', { exact: false }).textContent(), /3\.205\.000 đ/)
    const preview = dialog.locator('table.cash-allocation-preview')
    assert.match(await preview.getByRole('row').nth(1).textContent(), /0003.*14\/04\/2027.*6\.350\.000 đ.*0 đ/)
    assert.match(await preview.getByRole('row').nth(2).textContent(), /0004.*14\/09\/2027.*650\.000 đ.*3\.205\.000 đ/)
    assert.equal(await preview.evaluate(table => table.parentElement.scrollWidth <= table.parentElement.clientWidth + 1), true, 'All allocation columns fit without horizontal scrolling')
    if (process.env.UI_SCREENSHOT_DIR) await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/cash-auto-${width}.png` })
    await dialog.getByRole('button', { name: 'Trả hết 10.205.000 đ', exact: true }).click()
    assert.equal(await input.inputValue(), '10.205.000')
    await input.fill('10205001')
    await dialog.getByText(/Không thu quá dư nợ hiện tại/).waitFor()
    assert.equal(await dialog.getByRole('button', { name: 'Thu 10.205.001 đ', exact: true }).isEnabled(), false)
    await dialog.getByRole('tab', { name: 'Chọn khoản nợ', exact: true }).click()
    assert.deepEqual(await dialog.getByRole('listitem').locator('.font-mono').allTextContents(), [early.entryNumber, late.entryNumber])
    const checkbox = dialog.getByRole('checkbox', { name: `Chọn khoản ${early.entryNumber}`, exact: true })
    const selectedInput = dialog.getByRole('textbox', { name: `Số tiền trả cho ${early.entryNumber}`, exact: true })
    await checkbox.check()
    assert.equal(await selectedInput.inputValue(), '6.350.000')
    await selectedInput.fill('6350001')
    await dialog.getByText(/Không thu quá số còn nợ của khoản này/).waitFor()
    assert.equal(await dialog.getByRole('button', { name: 'Thu 6.350.001 đ', exact: true }).isEnabled(), false)
    await selectedInput.fill('100000')
    assert.equal(await checkbox.isChecked(), true)
    await dialog.getByText('Quá hạn 12 ngày', { exact: true }).waitFor()
    await dialog.getByText('Gốc 6.000.000 đ · Lãi 300.000 đ · Lãi trễ 50.000 đ', { exact: true }).waitFor()
    if (process.env.UI_SCREENSHOT_DIR) await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/cash-manual-${width}.png` })
    await checkbox.uncheck()
    assert.equal(await selectedInput.inputValue(), '')
    await dialog.getByRole('tab', { name: 'Trừ khoản đến hạn trước', exact: true }).click()
    await input.fill('7000000')
    await f.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Thu 7.000.000 đ' && !b.disabled))
    await f.context.route('**/api/payments/cash', async route => {
      posts++
      assert.equal(route.request().postDataJSON().amount, 7000000)
      await route.fulfill({ json: { ...payment('cash-saved', 'PAID'), amount: 7000000, note: 'Đã nhận tiền mặt', allocations: [
        { id: 'a1', debtEntryId: 'early', entryNumber: early.entryNumber, allocationType: 'DEBT', status: 'ACTIVE', allocatedAmount: 6350000 },
        { id: 'a2', debtEntryId: 'late', entryNumber: late.entryNumber, allocationType: 'DEBT', status: 'ACTIVE', allocatedAmount: 650000 },
      ] } })
    })
    let failBalance = true
    await f.context.route('**/api/customers/farmer/debt', route => route.fulfill(failBalance ? { status: 503, json: { detail: 'Unavailable' } } : { json: { currentBalance: 3205000 } }))
    await f.page.evaluate(() => {
      window.print = () => { window.receiptPrintCount = (window.receiptPrintCount || 0) + 1 }
      Object.defineProperty(navigator, 'share', { configurable: true, value: async data => { window.sharedReceipt = data } })
    })
    await dialog.getByRole('button', { name: 'Thu 7.000.000 đ', exact: true }).click()
    const receipt = f.page.getByRole('dialog', { name: 'Đã thu tiền — Biên nhận', exact: true })
    await receipt.getByText('PT-CASH-SAVED', { exact: true }).waitFor()
    await receipt.getByRole('button', { name: 'Thử lại', exact: true }).waitFor()
    failBalance = false
    await receipt.getByRole('button', { name: 'Thử lại', exact: true }).click()
    await receipt.getByText('Còn nợ sau thu:', { exact: false }).filter({ hasText: '3.205.000 đ' }).waitFor()
    const download = f.page.waitForEvent('download')
    await receipt.getByRole('button', { name: 'Tải biên nhận', exact: true }).click()
    const saved = await download
    assert.match(await readFile(await saved.path(), 'utf8'), /PT-CASH-SAVED[\s\S]*Còn nợ sau thu: 3\.205\.000 đ/)
    await receipt.getByRole('button', { name: 'Gửi biên nhận', exact: true }).click()
    assert.match(await f.page.evaluate(() => window.sharedReceipt.text), /PT-CASH-SAVED[\s\S]*Còn nợ sau thu: 3\.205\.000 đ/)
    await receipt.getByRole('button', { name: 'In biên nhận', exact: true }).click()
    await receipt.getByRole('button', { name: 'In biên nhận', exact: true }).click()
    assert.equal(await f.page.evaluate(() => window.receiptPrintCount), 2)
    assert.equal(posts, 1, 'Print/download/retry must never post a second payment')
    if (process.env.UI_SCREENSHOT_DIR) await f.page.screenshot({ path: `${process.env.UI_SCREENSHOT_DIR}/cash-receipt-${width}.png` })
    await f.page.emulateMedia({ media: 'print' })
    assert.equal(await f.page.locator('.cash-receipt-print').isVisible(), true)
    assert.equal(await receipt.isVisible(), false, 'Only receipt content is printed')
    assertClean(f.state)
    await f.context.close()
  }
  console.log('PASS cash allocation amounts, sorting, checkboxes, interest, overpayment blocking, persisted receipts, balance retry, download and isolated printing at 1440/390px')
  }
} finally {
  await browser.close()
}
