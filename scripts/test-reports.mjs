import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

// Browser contract tests use intercepted responses, never live store writes.
const { chromium } = await import(process.env.REPORT_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.REPORT_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.REPORT_BROWSER_CHANNEL })
const base = process.env.REPORT_TEST_URL || 'http://127.0.0.1:5174'
if (process.env.REPORT_SCREENSHOT_DIR) await mkdir(process.env.REPORT_SCREENSHOT_DIR, { recursive: true })
const pages = [
  ['/agent/orders', 'Tổng hợp đơn hàng', ['orders']],
  ['/agent/payments', 'Tổng hợp thanh toán', ['payments']],
  ['/agent/purchases/receipts', 'Tổng hợp nhập hàng', ['purchases']],
  ['/agent/returns', 'Tổng hợp trả hàng', ['returns']],
  ['/agent/refunds', 'Tổng hợp hoàn tiền', ['refunds']],
  ['/agent/deliveries', 'Tổng hợp giao hàng', ['deliveries']],
  ['/agent/debts', 'Tổng hợp công nợ', ['debt-aging', 'debt-collections', 'debt-by-customer-group']],
  ['/agent/credit-config?tab=TIERS', 'Mức sử dụng tín dụng', ['credit-exposure']],
  ['/agent/products', 'Giá trị tồn kho', ['inventory-valuation']],
  ['/agent/inventory/reports', 'Tổng hợp báo cáo kho', ['inventory-movement']],
  ['/agent', 'Kết quả kinh doanh', ['sales', 'revenue', 'revenue-summary']],
]
const businessCodes = ['ORDERS.READ', 'PAYMENTS.READ', 'GOODS_RECEIPTS.READ', 'SUPPLIERS.READ', 'RETURNS.READ', 'REFUNDS.READ', 'DELIVERIES.READ', 'DEBT.READ', 'CUSTOMER_GROUPS.READ', 'CREDIT_TIERS.READ', 'INVENTORY.READ', 'STAFF.READ', 'STORE_PRODUCTS.READ', 'PRODUCTS.READ']
const metrics = { orderCount: 3, fulfilledValue: 3000000, costOfGoods: 2000000, grossProfit: 1000000, returnValue: 100000, netSales: 2900000, averageOrderValue: 1000000, grossMarginPercent: 33.33 }
const operational = {
  sales: metrics,
  orders: { orderCount: 3, orderValue: 3000000 },
  payments: { paymentCount: 3, receivedAmount: 3000000, orderPaymentAmount: 2000000, debtRepaymentAmount: 1000000, refundedAmount: 100000, netReceivedAmount: 2900000 },
  purchases: { receiptCount: 2, purchaseAmount: 1500000 },
  returns: { returnCount: 1, returnAmount: 100000, debtAdjustmentAmount: 50000, refundAmount: 50000 },
  refunds: { refundCount: 1, refundedAmount: 50000 },
}
const credit = { creditLimit: 5000000, outstanding: 1000000, reservedCredit: 500000, exposure: 1500000, availableCredit: 3500000 }
const aging = { notDue: 1000000, days1To30: 500000, days31To60: 0, days61To90: 0, over90: 0, total: 1500000 }
let checks = 0
const pass = name => { checks++; console.log('PASS ' + name) }

async function fixture(role = 'STORE_OWNER', withReports = true, path = '/agent/orders', viewport = { width: 1440, height: 950 }) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'inline-report-browser-test'))
  const state = { codes: [...businessCodes, 'COUNTER_SALES.SELL', ...(withReports ? ['REPORTS.READ'] : [])], requests: [], mode: 'normal', salesMode: 'normal', delayFrom: '', salesDelayFrom: '' }
  await context.route('**/api/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    state.requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: request.method() })
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    const list = { items: [], page: 1, pageSize: 10, totalCount: 121, totalPages: 13 }
    if (url.pathname === '/api/auth/me') return json({ id: 'test-user', fullName: 'Người kiểm thử', name: 'Người kiểm thử', initials: 'KT', role, status: 'ACTIVE' })
    if (url.pathname === '/api/me/permissions') return json({ role, storeId: 'test-store', roleVersion: 1, memberVersion: 1, permissions: state.codes })
    if (url.pathname.endsWith('/unread-count')) return json({ count: 0 })
    if (url.pathname.startsWith('/api/realtime/')) return json({ title: 'Not available in the test' }, 404)
    if (url.pathname === '/api/catalog/categories') return json([])
    if (url.pathname === '/api/store-products') return json({ ...list, totalPages: 1 })
    if (url.pathname === '/api/products' && url.searchParams.get('Search')) return json({ ...list, totalCount: 4, totalPages: 1 })
    if (url.pathname === '/api/inventory/stock-movements' && url.searchParams.get('type')) return json({ ...list, totalCount: 9, totalPages: 1 })
    if (url.pathname === '/api/orders' && url.searchParams.get('status') === 'CANCELLED') return json({ ...list, totalCount: 0, totalPages: 0 })
    if (url.pathname === '/api/inventory/expiry-risk') return json({ ...list, items: [], summary: { lots: 0, knownRiskLots: 0, unknownRiskLots: 0, knownRiskValue: 0 }, withinDays: 30 })
    if (!url.pathname.startsWith('/api/reports/')) return json(list)
    if (url.pathname === '/api/reports/counter-sales-today') return json({ date: '2026-11-03', asOf: '2026-11-03T00:00:00Z', paidSalesRevenue: 0, completedOrderCount: 0, receivedAmount: 0, creditSalesAmount: 0 })
    if (url.pathname === '/api/reports/inventory-movement/export') return route.fulfill({ status: 200, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', headers: { 'Content-Disposition': 'attachment; filename="test-report.xlsx"' }, body: 'export-request-fixture' })
    const report = url.pathname.split('/').at(-1)
    if (state.mode === 'error') return json({ title: 'Unavailable', detail: 'Không tải được số liệu kiểm thử' }, 503)
    const period = { fromDate: url.searchParams.get('fromDate'), toDate: url.searchParams.get('toDate'), groupBy: url.searchParams.get('groupBy') || 'DAY' }
    if (report === 'sales') {
      if (period.fromDate === state.salesDelayFrom) await new Promise(resolve => setTimeout(resolve, 650))
      if (state.salesMode === 'error') return json({ title: 'Unavailable', detail: 'Không tải được lãi gộp kiểm thử' }, 503)
      const totals = state.salesMode === 'empty' ? Object.fromEntries(Object.keys(metrics).map(key => [key, 0])) : { ...metrics, costOfGoods: 1800000, grossProfit: period.fromDate === '2026-10-02' ? 1500000 : 1200000 }
      return json({ ...period, rows: [], totals })
    }
    if (report === 'orders' && period.fromDate === state.delayFrom) await new Promise(resolve => setTimeout(resolve, 650))
    if (operational[report]) {
      const totals = state.mode === 'empty' ? Object.fromEntries(Object.keys(operational[report]).map(key => [key, 0])) : { ...operational[report] }
      if (report === 'orders' && period.fromDate === '2026-10-02') totals.orderValue = 7000000
      return json({ ...period, rows: [], totals })
    }
    if (report === 'revenue') return json({ ...period, rows: [], page: 1, pageSize: 20, totalCount: 0, totalPages: 0, totals: metrics })
    if (report === 'revenue-summary') return json({ ...period, current: metrics, previousFromDate: '2026-09-01', previousToDate: '2026-09-10', previous: metrics, netSalesChangePercent: null })
    if (report === 'credit-exposure') return json({ asOf: '2026-10-10T03:00:00Z', rows: [], totals: credit })
    if (report === 'inventory-movement') return json({ ...period, rows: [], totals: { openingValue: 1000000, stockIn: 500000, returnIn: 0, adjustmentIn: 0, sale: -200000, adjustmentOut: 0, reversal: 0, closingValue: 1300000 } })
    if (report === 'inventory-valuation') return json({ rows: [], byCategory: [], totals: { stockValue: 1300000, expiredValue: 0 } })
    if (report === 'deliveries') return json({ ...period, rows: [], failureReasons: [], incidents: [], totals: { deliveries: 4, attempts: 5, successful: 3, partial: 1, failed: 1, successRate: 0.6 } })
    if (report === 'debt-aging') return json({ asOf: url.searchParams.get('asOf'), rows: [], totals: aging })
    if (report === 'debt-collections') return json({ ...period, rows: [], totals: { key: '', label: '', paymentCount: 2, collectedAmount: 250000 } })
    if (report === 'advisory-diagnosis') return json({ fromDate: period.fromDate, toDate: period.toDate, attributionDays: 7, advisory: { sessionCount: 0, farmerCount: 0, textSessionCount: 0, diagnosisSessionCount: 0, sessionsWithProducts: 0, estimatedValue: 0, convertedSessions: 0, conversionPercent: null, convertedOrderValue: 0 }, topProblems: [], diagnosis: { caseCount: 0, byCrop: [] } })
    if (report === 'debt-by-customer-group') return json({ rows: [{ customerGroup: null, customersWithDebt: 1, outstanding: 1500000, overdueAmount: 500000, totalCreditLimit: 5000000, utilization: 0.3 }] })
    throw new Error('Unexpected report: ' + report)
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(base + path)
  return { context, page, state, errors }
}
async function ready(page, title) {
  const section = page.getByRole('region', { name: title, exact: true })
  await section.waitFor()
  if (title === 'Tổng hợp báo cáo kho') {
    await section.getByText('1.300.000 đ', { exact: true }).waitFor()
    return section
  }
  if (title === 'Kết quả kinh doanh') {
    await page.waitForFunction(() => {
      // The owner's four figures, or the admin's six.
      const stats = document.querySelector('section[aria-label="Chỉ số chính"], section[aria-label="Chỉ số kinh doanh trong kỳ"]')
      return stats && !stats.querySelector('.animate-pulse')
    })
    return section
  }
  await section.getByRole('button', { name: `Làm mới ${title.toLowerCase()}`, exact: true }).waitFor()
  await page.waitForFunction(title => {
    const section = document.querySelector(`section[aria-label="${title}"]`)
    return section && section.querySelector('button')?.disabled === false
  }, title)
  return section
}
async function noReportMenu(page) {
  // Inventory planning has its own valid report route; only the retired catch-all menu stays absent.
  assert.equal(await page.locator('aside a[href="/agent/reports"]').count(), 0)
  assert.equal(await page.locator('aside').getByText('Báo cáo', { exact: true }).count(), 0)
}

try {
  const owner = await fixture()
  const orders = await ready(owner.page, 'Tổng hợp đơn hàng')
  await orders.getByText(/121\s*đơn hàng/).waitFor()
  assert.equal(await orders.getByRole('heading', { name: 'Kết quả tìm kiếm', exact: true }).count(), 1)
  assert.equal(await orders.getByText('3.000.000 đ', { exact: true }).count(), 1)
  assert.equal(await orders.getByText(/Độc lập với tìm kiếm và phân trang danh sách/).count(), 1)
  await noReportMenu(owner.page)
  if (process.env.REPORT_SCREENSHOT_DIR) await owner.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'inline-orders-desktop.png'), fullPage: true })
  pass('Order report cards sit beside the preserved search-result card, with explicit period and scope')

  for (const [path, title, endpoints] of pages) {
    await owner.page.goto(base + path)
    await ready(owner.page, title)
    if (path !== '/agent') assert.equal(await owner.page.locator('main .agrisage-kpi-card').count(), 4, path + ': one row of four cards')
    for (const endpoint of endpoints) assert(owner.state.requests.some(request => request.path === '/api/reports/' + endpoint), endpoint)
    await noReportMenu(owner.page)
  }
  const requestedReports = new Set(owner.state.requests.filter(request => request.path.startsWith('/api/reports/')).map(request => request.path))
  for (const endpoint of new Set(pages.flatMap(([, , endpoints]) => endpoints))) assert(requestedReports.has('/api/reports/' + endpoint), endpoint)
  assert(owner.state.requests.filter(request => request.path.startsWith('/api/reports/')).every(request => request.method === 'GET'))
  assert.deepEqual(owner.errors, [])
  pass('All core reporting APIs are requested, including sales on the current dashboard')

  const profit = owner.page.getByRole('region', { name: 'Chỉ số chính', exact: true }).getByRole('heading', { name: 'Lãi gộp', exact: true }).locator('..')
  assert.match(await profit.innerText(), /1\.200\.000 đ/)
  assert.match(await profit.innerText(), /Giá vốn 1\.800\.000 đ/)
  assert.match(await profit.innerText(), /Trước trả hàng/)
  const netCash = owner.page.getByRole('region', { name: 'Chỉ số chính', exact: true }).getByRole('heading', { name: 'Thu ròng', exact: true }).locator('..')
  assert.match(await netCash.innerText(), /2\.900\.000 đ/)
  assert.match(await netCash.innerText(), /Thực thu 3\.000\.000 đ/)
  assert.match(await netCash.innerText(), /Hoàn 100\.000 đ/)
  assert.match(await netCash.innerText(), /Gồm thu nợ 1\.000\.000 đ/)
  assert.equal(owner.state.requests.filter(r => r.path === '/api/reports/sales').at(-1).query.groupBy, 'DAY')
  if (process.env.REPORT_SCREENSHOT_DIR) {
    await owner.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'dashboard-sales-desktop.png'), animations: 'disabled' })
    await owner.page.setViewportSize({ width: 390, height: 844 })
    assert.equal(await owner.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await owner.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'dashboard-sales-mobile.png'), animations: 'disabled' })
    await owner.page.setViewportSize({ width: 1440, height: 950 })
  }
  pass('Dashboard profit and cost come from sales totals rather than the revenue-summary fixture')

  await owner.page.getByLabel('Từ ngày', { exact: true }).fill('2026-10-02')
  await profit.getByText('1.500.000 đ', { exact: true }).waitFor()
  assert.equal(owner.state.requests.filter(r => r.path === '/api/reports/sales').at(-1).query.fromDate, '2026-10-02')
  owner.state.salesDelayFrom = '2026-10-03'
  const slowSalesRequest = owner.page.waitForRequest(r => new URL(r.url()).pathname === '/api/reports/sales' && new URL(r.url()).searchParams.get('fromDate') === '2026-10-03')
  await owner.page.getByLabel('Từ ngày', { exact: true }).fill('2026-10-03')
  await slowSalesRequest
  await owner.page.getByLabel('Từ ngày', { exact: true }).fill('2026-10-02')
  await ready(owner.page, 'Kết quả kinh doanh')
  await owner.page.waitForTimeout(750)
  assert.match(await profit.innerText(), /1\.500\.000 đ/)
  pass('Sales follows the selected period and ignores a late response from the previous period')

  owner.state.salesMode = 'error'
  await owner.page.getByRole('button', { name: 'Làm mới số liệu', exact: true }).click()
  await profit.getByRole('alert').filter({ hasText: 'Không tải được lãi gộp kiểm thử' }).waitFor()
  assert.equal(await profit.getByText('1.500.000 đ', { exact: true }).count(), 0)
  assert.equal(await profit.getByText('—', { exact: true }).count(), 1)
  await owner.page.getByText('2.900.000 đ', { exact: true }).first().waitFor()
  owner.state.salesMode = 'empty'
  await owner.page.getByRole('button', { name: 'Làm mới số liệu', exact: true }).click()
  await profit.getByText('Giá vốn 0 đ', { exact: true }).waitFor()
  assert.equal(await profit.getByText('0 đ', { exact: true }).count(), 1)
  owner.state.salesMode = 'normal'
  pass('Sales refresh handles errors independently and renders a genuine zero without falling back to summary profit')

  const salesBeforeInvalidRange = owner.state.requests.filter(r => r.path === '/api/reports/sales').length
  await owner.page.getByLabel('Từ ngày', { exact: true }).fill('2020-01-01')
  await owner.page.getByRole('alert').filter({ hasText: 'Khoảng thời gian tối đa 366 ngày.' }).waitFor()
  assert.equal(owner.state.requests.filter(r => r.path === '/api/reports/sales').length, salesBeforeInvalidRange)
  assert.equal(await profit.getByText('Giá vốn 0 đ', { exact: true }).count(), 0)
  pass('An invalid dashboard period blocks the sales endpoint and clears the previous figures')

  // The advice report sits in the dashboard's "Tư vấn & AI" tab and loads when that tab opens.
  let response = owner.page.waitForResponse(r => new URL(r.url()).pathname === '/api/reports/advisory-diagnosis')
  await owner.page.goto(base + '/agent?tab=advice')
  await response
  response = owner.page.waitForResponse(r => new URL(r.url()).pathname === '/api/reports/counter-sales-today')
  await owner.page.goto(base + '/agent/counter-sales')
  await response
  response = owner.page.waitForResponse(r => new URL(r.url()).pathname === '/api/inventory/expiry-risk')
  await owner.page.goto(base + '/agent/inventory/reports/planning')
  await response
  await owner.page.goto(base + '/agent/inventory/reports')
  const download = owner.page.waitForEvent('download')
  response = owner.page.waitForResponse(r => new URL(r.url()).pathname === '/api/reports/inventory-movement/export')
  await owner.page.getByRole('button', { name: 'Xuất Excel', exact: true }).click()
  await response
  await download
  assert.equal(new Set(owner.state.requests.filter(r => r.path.startsWith('/api/reports/')).map(r => r.path)).size, 18)
  pass('All 18 owner report endpoints are connected, including counter sales, inventory export and advice on the dashboard; expiry risk is also requested')

  await owner.page.goto(base + '/agent/products')
  const products = await ready(owner.page, 'Giá trị tồn kho')
  await products.getByText(/121\s*sản phẩm/).waitFor()
  assert.equal(await products.getByText('1.300.000 đ', { exact: true }).count(), 1)
  const productReports = owner.state.requests.filter(request => request.path === '/api/reports/inventory-valuation').length
  await owner.page.getByPlaceholder('Tìm theo tên hoặc mã SKU...').fill('lúa')
  await products.getByText(/4\s*sản phẩm/).waitFor()
  assert.equal(owner.state.requests.filter(request => request.path === '/api/reports/inventory-valuation').length, productReports)
  if (process.env.REPORT_SCREENSHOT_DIR) await owner.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'inline-products-desktop.png'), fullPage: true })
  pass('Products displays the filtered result count beside current inventory values; searching does not refetch totals')

  await owner.page.goto(base + '/agent/inventory/movements')
  const movements = owner.page.getByRole('region', { name: 'Tổng hợp biến động kho' })
  await movements.getByText('121', { exact: true }).waitFor()
  const movementReports = owner.state.requests.filter(request => request.path === '/api/reports/inventory-movement').length
  await owner.page.locator('main select').selectOption('SALE')
  await movements.getByText('9', { exact: true }).waitFor()
  assert.equal(owner.state.requests.filter(request => request.path === '/api/reports/inventory-movement').length, movementReports)
  const movementResponse = owner.page.waitForResponse(r => new URL(r.url()).pathname === '/api/inventory/stock-movements'
    && new URL(r.url()).searchParams.get('fromDate') === '2026-10-02')
  await owner.page.getByLabel('Từ ngày', { exact: true }).fill('2026-10-02')
  await movementResponse
  assert.equal(owner.state.requests.filter(request => request.path === '/api/reports/inventory-movement').length, movementReports)
  const movementList = owner.state.requests.filter(request => request.path === '/api/inventory/stock-movements').at(-1)
  assert.equal(movementList.query.fromDate, '2026-10-02')
  assert.equal(movementList.query.page, '1')
  if (process.env.REPORT_SCREENSHOT_DIR) await owner.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'inline-movements-desktop.png'), fullPage: true })
  pass('Stock movements preserves the type-filtered count and date changes without requesting the separate report')

  for (const [path, summary, result] of [['/agent/products', 'Giá trị tồn kho', /121\s*sản phẩm/],
    ['/agent/inventory/movements', 'Tổng hợp biến động kho', /^121$/]]) {
    const limited = await fixture('STORE_OWNER', false, path)
    const scope = summary === 'Giá trị tồn kho' ? limited.page : limited.page.getByRole('region', { name: summary })
    await scope.getByText(result).first().waitFor()
    assert.equal(limited.state.requests.filter(request => request.path.startsWith('/api/reports/')).length, 0)
    assert.deepEqual(limited.errors, [])
    await limited.context.close()
  }
  pass('Products and stock movements show search results without requesting reports when REPORTS.READ is absent')

  await owner.page.goto(base + '/agent/orders')
  await ready(owner.page, 'Tổng hợp đơn hàng')
  {
    // on first load the list uses the same period as the summary (this month), so "Kết quả tìm kiếm" counts the same orders
    const today = new Date(Date.now() + 7 * 3600 * 1000).toISOString().slice(0, 10)
    const firstList = owner.state.requests.find(request => request.path === '/api/orders')
    const firstReport = owner.state.requests.find(request => request.path === '/api/reports/orders')
    assert.equal(firstList.query.fromDate, today.slice(0, 8) + '01')
    assert.equal(firstList.query.toDate, today)
    assert.equal(firstReport.query.fromDate, firstList.query.fromDate)
    assert.equal(firstReport.query.toDate, firstList.query.toDate)
    const shown = iso => [iso, iso.split('-').reverse().join('/')]   // the date inputs show dd/mm/yyyy
    const toolbarFrom = owner.page.getByLabel('Từ ngày', { exact: true })
    assert.ok(shown(firstList.query.fromDate).includes(await toolbarFrom.inputValue()))
    await toolbarFrom.fill('2026-10-05')
    await owner.page.getByRole('button', { name: 'Xóa lọc', exact: true }).click()
    assert.ok(shown(firstList.query.fromDate).includes(await toolbarFrom.inputValue()))
    assert.ok(shown(firstList.query.fromDate).includes(await owner.page.getByLabel('Tổng hợp đơn hàng: từ ngày').inputValue()))
  }
  pass('Orders open on this month for both the list and the summary, and "Xóa lọc" returns to it')
  await owner.page.getByLabel('Tổng hợp đơn hàng: từ ngày').fill('2026-10-02')
  await ready(owner.page, 'Tổng hợp đơn hàng')
  await owner.page.getByRole('region', { name: 'Tổng hợp đơn hàng' }).getByText('7.000.000 đ', { exact: true }).waitFor()
  const last = name => owner.state.requests.filter(request => request.path === '/api/' + name).at(-1)
  assert.equal(last('reports/orders').query.fromDate, '2026-10-02')
  await owner.page.waitForFunction(() => document.querySelector('input[placeholder="Tìm theo mã đơn, SĐT..."]') != null)
  for (let i = 0; i < 40 && last('orders').query.fromDate !== '2026-10-02'; i++) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(last('orders').query.fromDate, '2026-10-02')
  assert.equal(last('orders').query.page, '1')
  pass('Order dates update the API summary and business-list date filter together')

  owner.state.delayFrom = '2026-10-03'
  await owner.page.getByLabel('Tổng hợp đơn hàng: từ ngày').fill('2026-10-03')
  await owner.page.getByLabel('Tổng hợp đơn hàng: từ ngày').fill('2026-10-02')
  await ready(owner.page, 'Tổng hợp đơn hàng')
  await new Promise(resolve => setTimeout(resolve, 800))
  assert.equal(await owner.page.getByRole('region', { name: 'Tổng hợp đơn hàng' }).getByText('7.000.000 đ', { exact: true }).count(), 1)
  pass('Changing dates cancels stale requests so late totals cannot overwrite current cards')

  const before = owner.state.requests.filter(request => request.path === '/api/reports/orders').length
  await owner.page.getByLabel('Tổng hợp đơn hàng: từ ngày').fill('2020-01-01')
  await owner.page.getByRole('alert').filter({ hasText: 'Khoảng thời gian tối đa 366 ngày.' }).waitFor()
  assert.equal(owner.state.requests.filter(request => request.path === '/api/reports/orders').length, before)
  assert.equal(await owner.page.getByText('7.000.000 đ', { exact: true }).count(), 0)
  await owner.page.getByRole('heading', { name: 'Kết quả tìm kiếm', exact: true }).waitFor()
  pass('Invalid report periods block report requests and hide stale totals while keeping the list/search card')

  await owner.page.goto(base + '/agent/payments')
  const payments = await ready(owner.page, 'Tổng hợp thanh toán')
  assert.equal(await payments.getByText('2.900.000 đ', { exact: true }).count(), 1)
  owner.state.mode = 'error'
  await payments.getByRole('button', { name: 'Làm mới tổng hợp thanh toán' }).click()
  await payments.getByRole('alert').filter({ hasText: 'Không tải được số liệu kiểm thử' }).waitFor()
  assert.equal(await payments.getByText('2.900.000 đ', { exact: true }).count(), 0)
  await owner.page.getByRole('table').waitFor()
  owner.state.mode = 'empty'
  await payments.getByRole('button', { name: 'Làm mới tổng hợp thanh toán' }).click()
  await ready(owner.page, 'Tổng hợp thanh toán')
  assert.equal(await payments.getByText('0 đ', { exact: true }).count(), 3)
  owner.state.mode = 'normal'
  pass('Report errors do not break business lists, and empty periods display real zero totals')
  assert.deepEqual(owner.errors, [])
  await owner.context.close()

  const denied = await fixture('SALES_STAFF', false, '/sales/orders')
  await denied.page.getByRole('heading', { name: 'Kết quả tìm kiếm', exact: true }).waitFor()
  assert.equal(await denied.page.getByRole('region', { name: 'Tổng hợp đơn hàng' }).count(), 0)
  assert.equal(denied.state.requests.filter(request => request.path.startsWith('/api/reports/')).length, 0)
  await noReportMenu(denied.page)
  await denied.context.close()
  pass('Staff without REPORTS.READ retain business pages/search results and never request report data')

  const dashboardDenied = await fixture('STORE_OWNER', false, '/agent')
  await dashboardDenied.page.getByText('Cần quyền xem báo cáo').first().waitFor()
  assert.equal(dashboardDenied.state.requests.filter(r => r.path.startsWith('/api/reports/')).length, 0)
  await dashboardDenied.context.close()
  pass('A dashboard without REPORTS.READ never requests sales or any other report')

  // Today's counter figures need COUNTER_SALES.SELL, like selling at the counter, not REPORTS.READ (decision 2026-11-16).
  const counterStaff = await fixture('SALES_STAFF', false, '/sales/counter-sales')
  const counterCards = counterStaff.page.getByRole('region', { name: 'Báo cáo bán tại quầy hôm nay', exact: true })
  await counterCards.getByRole('button', { name: 'Làm mới báo cáo bán tại quầy', exact: true }).waitFor()
  await counterCards.getByText('Doanh thu hôm nay', { exact: true }).waitFor()
  await counterStaff.page.waitForFunction(() => !document.querySelector('section[aria-label="Báo cáo bán tại quầy hôm nay"] .animate-pulse'))
  assert.equal(await counterCards.getByText('Cần quyền bán tại quầy').count(), 0)
  assert.equal(await counterCards.getByText('0 đ', { exact: true }).count(), 3)
  assert.deepEqual([...new Set(counterStaff.state.requests.filter(r => r.path.startsWith('/api/reports/')).map(r => r.path))], ['/api/reports/counter-sales-today'])
  await counterStaff.context.close()
  pass('Sales staff without REPORTS.READ see today\'s counter figures and request no other report')

  const delegated = await fixture('SALES_STAFF', true, '/sales/orders')
  await ready(delegated.page, 'Tổng hợp đơn hàng')
  await noReportMenu(delegated.page)
  await delegated.context.close()
  pass('Delegated sales staff see report cards inside the existing sales menu')

  const admin = await fixture('ADMIN', true, '/admin/credit-config?tab=TIERS')
  const creditSection = await ready(admin.page, 'Mức sử dụng tín dụng')
  assert.equal(await creditSection.getByText('3.500.000 đ', { exact: true }).count(), 1)
  await noReportMenu(admin.page)
  await admin.page.goto(base + '/')
  await ready(admin.page, 'Kết quả kinh doanh')
  await admin.page.getByText('Giá vốn 1.800.000 đ', { exact: true }).waitFor()
  assert(admin.state.requests.some(r => r.path === '/api/reports/sales'))
  assert.deepEqual(admin.errors, [])
  await admin.context.close()
  pass('Admin credit metrics and dashboard sales report use their authorized endpoints')

  const mobile = await fixture('STORE_OWNER', true, '/agent/orders', { width: 390, height: 844 })
  await ready(mobile.page, 'Tổng hợp đơn hàng')
  assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false)
  await noReportMenu(mobile.page)
  if (process.env.REPORT_SCREENSHOT_DIR) await mobile.page.screenshot({ path: join(process.env.REPORT_SCREENSHOT_DIR, 'inline-orders-mobile.png'), fullPage: true })
  assert.deepEqual(mobile.errors, [])
  await mobile.context.close()
  pass('Embedded cards remain readable on mobile without horizontal page overflow')
  console.log(`${checks} embedded-report browser checks passed`)
} catch (error) {
  for (const context of browser.contexts()) for (const page of context.pages()) {
    console.error('Report test failed at ' + page.url())
    console.error((await page.locator('body').innerText().catch(() => '')).slice(0, 1600))
  }
  throw error
} finally { await browser.close() }
