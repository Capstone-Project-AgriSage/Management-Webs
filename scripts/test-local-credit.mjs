import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Run only against a fresh, disposable --seed-debt-demo instance. This posts one actual local credit sale or cash receipt.
const scenario = process.argv[2]
const fixtures = {
  journey: ['15.800.000', '4.800.000', '0', null],
  returned: ['14.009.550', '3.009.550', '3.009.550', null],
  sale: ['14.000.000', '3.000.000', '3.600.000', 1],
  cash: ['14.000.000', '3.000.000', '2.750.000', null],
  season: ['14.600.000', '3.600.000', '4.200.000', 2],
  month: ['15.200.000', '4.200.000', '4.800.000', 0],
}
assert.ok(Object.hasOwn(fixtures, scenario), 'Choose sale, cash, season, month, journey or returned')
const [storeBefore, before, after, plan] = fixtures[scenario]
assert.ok(process.env.DebtDemo__Password, 'Supply the local demo password')
const origin = scenario === 'journey' ? 'http://127.0.0.1:50954' : scenario === 'returned' ? 'http://127.0.0.1:50952' : scenario !== 'cash' ? 'http://127.0.0.1:50950' : 'http://127.0.0.1:50951'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL, headless: true })
const output = path.resolve('../.runlogs/local-credit', scenario)
fs.mkdirSync(output, { recursive: true })

async function openClient(farmer, driver = false) {
  const root = path.resolve(farmer ? '../Farmer-Web/dist' : 'dist')
  const page = await browser.newPage({ serviceWorkers: 'block', viewport: { width: 1440, height: 960 } })
  page.setDefaultTimeout(30000)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin === 'http://127.0.0.1:55997' && route.request().method() === 'GET') return route.continue()
    if (url.origin !== origin) return route.abort()
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/hubs/')) return route.continue()
    const file = path.resolve(root, '.' + url.pathname)
    const found = file.startsWith(root + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()
    return route.fulfill({ path: found ? file : path.join(root, 'index.html') })
  })
  await page.goto(origin + '/login')
  await page.locator('input[type=text]').first().fill(farmer ? '0900000001' : driver ? 'demo.staff@agrisage.demo' : 'demo.owner@agrisage.demo')
  await page.locator('input[type=password]').fill(process.env.DebtDemo__Password)
  await page.locator('button[type=submit]').first().click()
  await page.waitForURL(url => !url.pathname.includes('login'))
  return page
}

try {
  const page = await openClient(false)
  const screenshot = name => page.screenshot({ path: path.join(output, name + '.png') })
  await page.goto(origin + '/agent/debts?tab=policy')
  await page.getByText('Ngày chốt', { exact: false }).first().waitFor()
  await screenshot('policy')
  await page.goto(origin + '/agent/debts')
  await page.getByText(storeBefore, { exact: false }).first().waitFor()
  if (scenario === 'journey') {
    await journey(page)
  } else if (scenario === 'returned') {
    await screenshot('dashboard')
    for (const [url, label, kind] of [['/agent/debts/reports', 'công nợ', 'debt'], ['/agent', 'doanh thu', 'revenue']]) {
      await page.goto(origin + url)
      const region = page.getByRole('region', { name: 'Đối soát ' + label })
      const response = page.waitForResponse(r => r.url().includes('/financial-statement?'))
      await region.getByRole('button', { name: 'Đối soát ' + label }).click()
      const statement = await (await response).json()
      const amount = kind === 'debt' ? statement.total.closing : statement.cash.totals.receivedAmount
      const metric = kind === 'debt' ? 'Gốc cuối kỳ' : 'Tiền thực thu'
      const value = region.getByText(metric, { exact: true }).locator('..').locator('dd')
      await value.waitFor()
      assert.equal((await value.innerText()).replace(/[^0-9-]/g, ''), String(amount))
      await region.screenshot({ path: path.join(output, kind + '.png') })
      const download = page.waitForEvent('download')
      await region.getByRole('button', { name: 'Xuất Excel ' + label }).click()
      const file = await download
      assert.match(file.suggestedFilename(), /[.]xlsx$/i)
      await file.saveAs(path.join(output, kind + '.xlsx'))
    }
    const farmer = await openClient(true)
    await farmer.goto(origin + '/debt')
    await farmer.getByText(after, { exact: false }).first().waitFor()
    await farmer.getByRole('button', { name: /Trả nợ ngay/ }).first().click()
    await farmer.locator('#repay-amount').fill('9550')
    await farmer.getByText(/Trừ gốc 0.*trả lãi 9.550/).waitFor()
    await farmer.screenshot({ path: path.join(output, 'joint.png') })
    await farmer.getByRole('tab', { name: 'Chọn khoản nợ' }).click()
    const buttons = farmer.getByRole('button', { name: 'Trả hết', exact: true })
    await buttons.nth(0).click()
    await buttons.nth(1).click()
    await farmer.getByText(/Trừ gốc 0.*trả lãi 9.550/).waitFor()
    await farmer.screenshot({ path: path.join(output, 'manual.png') })
  } else {
  await page.goto(origin + '/agent/counter-sales')
  await page.getByText('Khách quen', { exact: true }).first().click()
  await page.getByPlaceholder('Tìm theo tên hoặc số điện thoại...').fill('0900000001')
  await page.getByText('Nông dân demo - bình thường', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Thu nợ · ' + before }).waitFor()
  if (plan !== null) {
    await page.getByText('Phân NPK demo', { exact: true }).first().click()
    const modal = page.getByText('Chọn quy cách bán', { exact: true })
    const credit = page.getByText('Mua chịu', { exact: true }).first()
    await modal.or(credit).first().waitFor()
    if (await modal.isVisible()) await page.getByText(/Bao 50 kg/).last().click()
    await credit.click()
    const agree = page.getByRole('checkbox', { name: /Đã đọc lịch trả/ })
    await agree.waitFor()
    assert.ok(await page.locator('input[name=credit-plan]').last().isChecked())
    assert.equal(await agree.isChecked(), false)
    await page.locator('input[name=credit-plan]').nth(plan).check()
    await agree.check()
    await screenshot('terms')
    await page.getByRole('button', { name: 'Xác nhận bán chịu' }).click()
    await page.getByText(/Tôi đã kiểm tra lô/).click()
    await page.getByRole('button', { name: 'Xác nhận bán chịu & bàn giao' }).click()
    await page.getByText('Đã hoàn tất bán hàng').first().waitFor()
  } else {
    await page.getByRole('button', { name: /Thu nợ ·/ }).click()
    await page.locator('#cash-amount').fill('250000')
    await page.getByText(/Thu lãi 0 đ · Thu gốc 250.000 đ/).waitFor()
    await screenshot('preview')
    await page.getByRole('button', { name: 'Xác nhận thu tiền' }).click()
    await page.getByText(/Thu nợ · 2.750.000/).first().waitFor()
  }
  await screenshot('pos')
  if (scenario === 'sale') {
    await page.goto(origin + '/agent/debts?tab=policy')
    await page.locator('#policy-cutoffDay').fill('15')
    await page.locator('#policy-minimumPrincipal').fill('200000')
    for (const name of ['2', '12']) await page.getByRole('checkbox', { name, exact: true }).uncheck()
    await page.locator('#policy-maxMoves').fill('2')
    await page.locator('#policy-maxAddedMonths').fill('3')
    await page.locator('#policy-maxTotalMonths').fill('12')
    const saved = page.waitForResponse(r => r.url() === origin + '/api/debt-policy' && r.request().method() === 'PUT')
    await page.getByRole('button', { name: 'Lưu thay đổi' }).click()
    const response = await saved
    assert.equal(response.status(), 200)
    const policy = await response.json()
    assert.deepEqual(policy.allowedMonths, [3, 6, 9])
    assert.deepEqual(policy.installmentLimits, { maxMoves: 2, maxAddedMonths: 3, maxTotalMonths: 12 })
    await page.reload()
    await page.locator('#policy-maxMoves').waitFor()
    assert.equal(await page.locator('#policy-maxMoves').inputValue(), '2')
    await page.locator('#policy-maxMoves').scrollIntoViewIfNeeded()
    await screenshot('saved-policy')
  }
  const farmer = await openClient(true)
  await farmer.goto(origin + '/debt')
  await farmer.getByText(after, { exact: false }).first().waitFor()
  await farmer.screenshot({ path: path.join(output, 'farmer.png') })
  }
} finally {
  await browser.close()
}

// Disposable three-plan fixture, first installment 39 days overdue, driver assigned the demo staff role.
async function journey(page) {
  const button = name => page.getByRole('button', { name, exact: true }).last()
  const shot = name => page.screenshot({ path: path.join(output, name + '.png') })
  const response = async (part, click) => {
    const pending = page.waitForResponse(r => r.url().includes(part) && ['PUT', 'POST', 'PATCH'].includes(r.request().method()))
    await click()
    const r = await pending
    assert.ok(r.ok(), part + ' HTTP ' + r.status())
    return r.json()
  }
  const customer = 'Nông dân demo - bình thường'
  await page.goto(origin + '/agent/debts?tab=entries')
  const first = page.getByText(/DE-\d{8}-0001/).first()
  await first.click()
  await button('Giãn lịch trả góp').click()
  await page.locator('#prompt-reasonCode').selectOption('KHO_KHAN')
  await page.locator('#prompt-months').selectOption('1')
  await page.locator('#prompt-chargeInterest').selectOption('false')
  await page.locator('textarea').last().fill('QA Local')
  const moved = await response('/reschedule', () => button('Giãn lịch').click())
  console.log('Rescheduled', moved.id, moved.dueDate)
  await page.reload()
  await first.click()
  await button('Miễn/giảm lãi').click()
  await page.locator('#prompt-reasonCode').selectOption('KHO_KHAN')
  await page.locator('#prompt-amount').fill('1000')
  await page.locator('textarea').last().fill('QA Local')
  await shot('waiver')
  await response('/waive-interest', () => button('Miễn lãi').click())

  await page.goto(origin + '/agent/credit-config')
  await page.getByRole('tab', { name: 'Hạng tín dụng' }).click()
  await page.getByRole('button', { name: 'Thêm hạng' }).click()
  const dialog = page.getByRole('dialog').last()
  await dialog.getByLabel(/Lý do thiết lập/).fill('QA Local')
  await dialog.getByLabel(/Tên hạng/).fill('Local972')
  await dialog.getByLabel(/Hạn mức mặc định/).fill('25000000')
  await dialog.locator('#prompt-monthlyInterestRate').fill('1.1')
  await button('Tạo hạng').click()
  await page.getByText('Local972', { exact: true }).first().waitFor()
  await shot('tier')
  await page.goto(origin + '/agent/farmers')
  await button('Thao tác khách hàng ' + customer).click()
  await page.getByRole('menuitem', { name: 'Xem chi tiết' }).click()
  await page.getByRole('tab', { name: 'Tín dụng' }).click()
  await button('Đổi hạn mức / hạng').click()
  await dialog.locator('select').selectOption({ label: 'Local972 — 25.000.000 đ, 30 ngày' })
  await dialog.getByLabel(/Hạn mức mới/).fill('25000000')
  await dialog.getByLabel(/Lý do/).fill('QA Local')
  await dialog.getByRole('button', { name: 'Lưu' }).click()
  await page.getByText(/Hạng Local972/).first().waitFor()
  await page.getByText(/20.187.950/).first().waitFor()
  await shot('limit')
  async function counter() {
    await page.goto(origin + '/agent/counter-sales')
    await page.getByText('Khách quen', { exact: true }).first().click()
    await page.getByPlaceholder('Tìm theo tên hoặc số điện thoại...').fill('0900000001')
    await page.getByText(customer, { exact: true }).first().click()
  }
  await counter()
  await page.getByText('Phân NPK demo', { exact: true }).first().click()
  const credit = page.getByText('Mua chịu', { exact: true }).first()
  const modal = page.getByText('Chọn quy cách bán', { exact: true })
  await modal.or(credit).first().waitFor()
  if (await modal.isVisible()) await page.getByText(/Bao 50 kg/).last().click()
  await credit.click()
  await page.locator('#overdue-reason').waitFor()
  assert.equal(await page.locator('input[name=credit-plan]').count(), 0)
  await shot('blocked')
  await page.locator('#overdue-reason').fill('QA Local - duyệt riêng đơn')
  await page.locator('input[name=credit-plan]').first().check()
  await page.getByRole('checkbox', { name: /Đã đọc lịch trả/ }).check()
  await shot('override')
  await button('Xác nhận bán chịu').click()
  await page.getByText(/Tôi đã kiểm tra lô/).click()
  await button('Xác nhận bán chịu & bàn giao').click()
  await page.getByText('Đã hoàn tất bán hàng').first().waitFor()
  await shot('sold')
  await counter()
  await page.getByRole('button', { name: /Thu nợ · 5.412.050/ }).click()
  await page.locator('#cash-amount').fill('5412050')
  await page.getByText(/Trừ gốc 5.400.000 đ, trả lãi 12.050 đ/).waitFor()
  await shot('payall')
  await button('Xác nhận thu tiền').click()
  await page.getByText(/Đã thu 5.412.050/).first().waitFor()
  await shot('paid')
  console.log('POS settled')

  const farmer = await openClient(true)
  await farmer.goto(origin + '/orders')
  await farmer.locator('a[href^="/orders/"]').filter({ hasText: /OD-\d{8}-0004/ }).first().click()
  await farmer.getByRole('button', { name: 'Yêu cầu trả hàng', exact: true }).click()
  const form = farmer.locator('#farmer-return-form')
  await form.locator('[type=number]').first().fill('1')
  await form.locator('select').first().selectOption('OTHER')
  await form.locator('textarea').first().fill('QA Local')
  const proof = { name: 'proof.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }
  await form.locator('[type=file]').setInputFiles(proof)
  for (const [label, value] of [['Người giao hàng trả', 'Demo'], ['Số điện thoại lấy hàng', '0900000001'],
    ['Số nhà, đường, ấp', '10 Demo'], ['Tỉnh/thành phố', 'Cần Thơ']]) {
    await form.getByLabel(new RegExp(label)).fill(value)
  }
  // Forward the UI request and a second identical request at once. Never send outside loopback.
  let replay
  await farmer.route(origin + '/api/me/returns', async route => {
    if (route.request().method() !== 'POST') return route.fallback()
    assert.ok(route.request().postDataJSON().operationKey)
    const [first, second] = await Promise.all([route.fetch({ maxRedirects: 0 }), route.fetch({ maxRedirects: 0 })])
    replay = [first, second]
    await route.fulfill({ response: first })
  })
  const created = farmer.waitForResponse(r => r.url() === origin + '/api/me/returns' && r.request().method() === 'POST')
  await farmer.getByRole('button', { name: 'Gửi yêu cầu trả hàng' }).click()
  assert.equal((await created).status(), 201)
  const [one, two] = await Promise.all(replay.map(async r => { assert.equal(r.status(), 201); return r.json() }))
  assert.ok(one.id && one.requiresStaffPickup)
  assert.equal(one.id, two.id)
  console.log('Return', one.orderNumber, one.returnNumber, one.id, two.id)
  await farmer.getByText(one.returnNumber, { exact: true }).first().waitFor()
  await farmer.screenshot({ path: path.join(output, 'requested.png') })
  await farmer.close()

  await page.goto(origin + '/agent/returns/' + one.id)
  await button('Duyệt yêu cầu').click()
  await response('/approve', () => button('Duyệt').click())
  await page.getByLabel('Nhân viên lấy hàng', { exact: true }).selectOption({ index: 1 })
  assert.equal(await button('Khách tự mang hàng đến').count(), 0)
  const assigned = await response('/assign-pickup', () => button('Phân công lấy hàng').click())
  await shot('assigned')
  const driver = await openClient(false, true)
  await driver.goto(origin + '/delivery/pickups/' + assigned.collection.pickups[0].id)
  await driver.locator('#pickup-proof').setInputFiles(proof)
  await driver.getByRole('button', { name: 'Xác nhận đã lấy hàng' }).click()
  await driver.getByText('Xem ảnh đã lấy hàng').first().waitFor()
  await driver.screenshot({ path: path.join(output, 'pickup.png') })
  await driver.close()
  await page.reload()
  await button('Đã nhận hàng trả về').click()
  await response('/receive', () => button('Đã nhận hàng').click())
  await page.locator('[aria-label="Tình trạng hàng trả"]').selectOption('RESELLABLE')
  await page.getByLabel('Ghi chú kiểm tra').fill('QA Local')
  await response('/inspection', () => button('Lưu').click())
  await button('Chốt kết quả kiểm tra').click()
  const checked = await response('/complete-inspection', () => button('Chốt kiểm tra').click())
  assert.equal(checked.totalRefundAmount, 600000)
  assert.equal(checked.totalDebtAdjustment, 0)
  await button('Tạo khoản hoàn tiền').click()
  await button('Tạo khoản hoàn').click()
  await page.getByRole('button', { name: /Thao tác khoản hoàn/ }).click()
  await page.getByRole('menuitem', { name: 'Đã hoàn tiền' }).click()
  await button('Đã hoàn tiền').click()
  await page.getByText(/Đã hoàn 600.000 đ/).first().waitFor()
  await shot('refunded')
  console.log('Refunded', checked.totalRefundAmount)
}
