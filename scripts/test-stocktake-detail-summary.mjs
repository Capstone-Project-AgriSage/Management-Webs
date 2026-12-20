import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'

// Intercept every API: exercise a large sheet without changing any store data.
const { chromium } = await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const base = process.env.UI_TEST_URL || 'http://agrisage.test'
const stamp = '2026-12-07T12:00:00Z'
const empty = { items: [], page: 1, pageSize: 10, totalCount: 0, totalPages: 0 }
const out = process.env.UI_SCREENSHOT_DIR
if (out) await mkdir(out, { recursive: true })

async function fixture({ blind = false, draft = false, grouped = false, approved = false, grain = false, fresh = false, readOnly = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'stocktake-layout-test'))
  let items = Array.from({ length: 38 }, (_, i) => ({
    id: `line-${i}`, inventoryLotId: `lot-${i}`, sku: `SP-${grouped ? i % 25 : i}`, productName: `Sản phẩm kiểm kê ${i + 1}`,
    baseUnit: i === 3 ? 'BOTTLE' : 'KG', lotNumber: `LO-${i}`, expiryDate: '2028-08-31',
    displayPackaging: i === 3 ? null : { unitCode: 'BAG', conversionToBase: 50 },
    systemQuantitySnapshot: i === 3 ? 50 : 100, snapshotAt: stamp,
    countedQuantity: draft || fresh || i === 2 ? null : i === 0 ? 80 : i === 1 ? 120 : i === 3 ? 45 : i === 4 ? 90 : 100,
    unitCostSnapshot: 1000, reasonCode: 'OTHER', note: null, countedBy: 'test-user', countedAt: stamp, isStale: !draft && i === 4,
  })).map(item => ({ ...item, differenceQuantity: item.countedQuantity === null ? null : item.countedQuantity - item.systemQuantitySnapshot,
    differenceCostValue: item.countedQuantity === null ? null : (item.countedQuantity - item.systemQuantitySnapshot) * 1000 }))
  if (approved) items = [15, 40, 40, 40, 38, 40, 400].map((quantity, i) => ({ ...items[i], sku: 'AMISTAR', productName: 'Amistar Top 325SC – trị khô vằn, lem lép hạt', baseUnit: 'BOTTLE', displayPackaging: null,
    systemQuantitySnapshot: quantity, countedQuantity: i === 4 ? 35 : quantity, isStale: false, differenceQuantity: i === 4 ? -3 : 0,
    unitCostSnapshot: 85100, differenceCostValue: i === 4 ? -255300 : 0 }))
  if (grain) items = [2000, 850, 600, 280].map((quantity, i) => ({ ...items[i], sku: 'DAP', productName: 'Phân bón phức hợp DAP Đình Vũ 16-44+S', baseUnit: 'KG',
    displayPackaging: { unitCode: 'BAG', conversionToBase: 50, levels: [{ unitCode: 'BAG', conversionToBase: 50 }] },
    lotNumber: i === 3 ? null : `DAP-${i}`, expiryDate: i === 3 ? null : '2028-08-31',
    systemQuantitySnapshot: quantity, countedQuantity: null, differenceQuantity: null, differenceCostValue: null, isStale: false }))
  const sheet = () => ({ id: 'large-sheet', stocktakeNumber: 'ST-38-LOTS', status: approved ? 'APPROVED' : draft ? 'DRAFT' : 'IN_PROGRESS',
    createdBy: 'test-user', assignedTo: 'test-user', assignedName: 'Nhân viên kiểm thử', countsHidden: blind,
    createdAt: stamp, startedAt: draft ? null : stamp, startedBy: 'test-user', completedAt: approved ? stamp : null, completedBy: approved ? 'test-user' : null,
    totals: { lines: 38, counted: items.filter(i => i.countedQuantity !== null).length, withDifference: 4, differenceCostValue: -15000 },
    movements: approved ? [{ id: 'movement-1', movementNumber: 'SM-20261207-0109', movementType: 'ADJUSTMENT_OUT' }] : [], items,
  })
  const saves = []
  await context.route('**/api/**', async route => {
    const request = route.request(), path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path.includes('/realtime')) return route.abort()
    const send = json => route.fulfill({ json })
    if (path === '/api/auth/me') return send({ id: 'test-user', fullName: 'Người kiểm thử', role: 'ADMIN', status: 'ACTIVE' })
    if (path === '/api/me/permissions') return send({ role: 'ADMIN', storeId: 'store-test', permissions: ['STOCKTAKES.READ', ...(!readOnly ? ['STOCKTAKES.UPDATE'] : []), 'STOCKTAKES.START', 'STOCKTAKES.COMPLETE'] })
    if (path.endsWith('/unread-count')) return send({ count: 0 })
    if (path === '/api/stocktakes/large-sheet/counts') {
      const { counts } = request.postDataJSON(); saves.push(counts)
      items = items.map(item => {
        const count = counts.find(c => c.itemId === item.id)
        return count ? { ...item, ...count, differenceQuantity: count.countedQuantity - item.systemQuantitySnapshot,
          differenceCostValue: (count.countedQuantity - item.systemQuantitySnapshot) * 1000 } : item
      })
      return send(sheet())
    }
    if (path === '/api/stocktakes/large-sheet') return send(sheet())
    return send(empty)
  })
  const page = await context.newPage(), errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(`${base}/agent/inventory/stocktake/large-sheet`)
  await page.getByText('Xem tổng số lượng theo đơn vị', { exact: true }).click()
  const summary = page.getByRole('region', { name: 'Tổng số lượng theo đơn vị', exact: true })
  await summary.waitFor()
  const list = page.getByRole('region', { name: 'Danh sách lô kiểm đếm', exact: true })
  const quantity = unit => summary.getByRole('row').filter({ has: page.getByRole('rowheader', { name: unit, exact: true }) })
  return { context, page, summary, list, quantity, saves, errors }
}

async function openAllProducts(list) {
  for (const button of await list.locator('.stocktake-product-toggle').all()) {
    if (await button.getAttribute('aria-expanded') === 'false') await button.click()
  }
}

try {
  const f = await fixture()
  const { page, list, summary, quantity } = f
  assert.equal(await page.getByRole('combobox', { name: 'Số sản phẩm kiểm kê mỗi trang', exact: true }).count(), 0)
  assert.equal(await page.locator('.modal-panel').evaluate(el => el.getBoundingClientRect().width > 1024), true)
  for (const width of [1440, 1280, 1024]) {
    await page.setViewportSize({ width, height: 1000 })
    assert.equal(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, `No horizontal table scrollbar at ${width}px`)
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  assert.equal(await list.locator('.stocktake-product-group').count(), 10)
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 1, 'Only the first product is expanded initially')
  await openAllProducts(list)
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 10)
  assert.equal(await page.getByRole('link', { name: 'Danh sách kiểm kê', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Tải lại', exact: true }).count(), 0)
  assert.deepEqual(await list.getByRole('columnheader').allTextContents(), ['', 'Sản phẩm / Lô', 'Sổ sách', 'Thực đếm', 'Lệch', 'Lý do', 'Trạng thái', 'Thao tác'])
  assert.deepEqual(await quantity('kg').locator('td:not(.stocktake-selection-cell)').allTextContents(), ['3.700 kg', '3.500 kg', '20 kg', '20 kg'])
  assert.deepEqual(await quantity('chai').locator('td:not(.stocktake-selection-cell)').allTextContents(), ['50 chai', '45 chai', '0 chai', '5 chai'])
  assert.equal(await list.evaluate(el => el.clientHeight <= 520 && el.scrollHeight > el.clientHeight), true)
  await page.getByRole('button', { name: 'Trang 4', exact: true }).click()
  await openAllProducts(list)
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 8)
  assert.equal(await quantity('kg').locator('td:not(.stocktake-selection-cell)').first().innerText(), '3.700 kg')
  await page.getByRole('button', { name: 'Trang 1', exact: true }).click()
  await page.getByRole('spinbutton', { name: 'Số đếm lô LO-2 Sản phẩm kiểm kê 3', exact: true }).fill('0')
  assert.equal(await quantity('kg').locator('td:not(.stocktake-selection-cell)').nth(3).innerText(), '120 kg', 'An explicitly counted zero is a real shortage')
  await page.getByRole('spinbutton', { name: 'Số đếm lô LO-2 Sản phẩm kiểm kê 3', exact: true }).fill('')
  assert.equal(await quantity('kg').locator('td:not(.stocktake-selection-cell)').nth(3).innerText(), '20 kg', 'A cleared/uncounted value is not a shortage')
  await page.getByRole('spinbutton', { name: 'Số đếm lô LO-2 Sản phẩm kiểm kê 3', exact: true }).fill('1.4')
  await page.getByRole('button', { name: 'Trang 2', exact: true }).click()
  await page.getByRole('spinbutton', { name: 'Số đếm lô LO-10 Sản phẩm kiểm kê 11', exact: true }).fill('1.9')
  await list.getByLabel('Chi tiết lô LO-10', { exact: true }).click()
  await list.getByRole('combobox', { name: 'Lý do chênh lệch lô LO-10', exact: true }).selectOption('')
  await page.getByRole('button', { name: 'Trang 1', exact: true }).click()
  assert.equal(await page.getByRole('spinbutton', { name: 'Số đếm lô LO-2 Sản phẩm kiểm kê 3', exact: true }).inputValue(), '1')
  assert.equal(await page.getByRole('spinbutton', { name: 'Số lẻ lô LO-2 Sản phẩm kiểm kê 3', exact: true }).inputValue(), '20')
  assert.deepEqual(await quantity('kg').locator('td:not(.stocktake-selection-cell)').allTextContents(), ['3.700 kg', '3.565 kg', '20 kg', '55 kg'])
  await page.getByPlaceholder('Lọc theo sản phẩm, mã hoặc số lô...').fill('Sản phẩm kiểm kê 38')
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 1)
  assert.equal(await quantity('kg').locator('td:not(.stocktake-selection-cell)').nth(3).innerText(), '55 kg')
  await page.getByPlaceholder('Lọc theo sản phẩm, mã hoặc số lô...').fill('')
  await page.getByRole('button', { name: 'Lưu số đếm (2)', exact: true }).click()
  await page.getByText('Chọn lý do chênh lệch', { exact: true }).waitFor()
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 1, 'A validation failure on another page must bring its row into view')
  assert.equal(f.saves.length, 0)
  await list.getByRole('combobox', { name: 'Lý do chênh lệch lô LO-10', exact: true }).selectOption('DAMAGED')
  await page.getByRole('button', { name: 'Lưu số đếm (2)', exact: true }).click()
  await page.getByRole('button', { name: 'Lưu số đếm', exact: true }).waitFor()
  assert.equal(f.saves[0].find(c => c.itemId === 'line-10').reasonCode, 'DAMAGED', 'The inline damage reason is saved with the count')
  assert.deepEqual(f.saves[0].map(c => [c.itemId, c.countedQuantity]), [['line-2', 70], ['line-10', 95]])
  await page.getByRole('combobox', { name: 'Phạm vi kiểm kê', exact: true }).selectOption('shortage')
  await openAllProducts(list)
  assert.equal(await list.locator('tbody > tr.stocktake-lot-row').count(), 4)
  assert.equal(await summary.getByRole('cell', { name: '55 kg', exact: true }).count(), 1)
  await page.getByRole('combobox', { name: 'Phạm vi kiểm kê', exact: true }).selectOption('all')
  await page.getByText('Xem tổng số lượng theo đơn vị', { exact: true }).click()
  await page.locator('.modal-body').evaluate(el => { el.scrollTop = 0 })
  if (out) await page.screenshot({ path: `${out}/desktop.png`, fullPage: true })
  await page.setViewportSize({ width: 820, height: 720 })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true)
  if (out) await page.screenshot({ path: `${out}/compact.png`, fullPage: true })
  assert.deepEqual(f.errors, [])
  await f.context.close()
  console.log('PASS 38 lots: bounded list, pagination, mixed-unit totals, uncounted/stale exclusions, live edits and saving across pages')

  const blind = await fixture({ blind: true })
  assert.deepEqual(await blind.quantity('kg').locator('td:not(.stocktake-selection-cell)').allTextContents(), ['—', '3.500 kg', '—', '—'])
  assert.equal(await blind.list.getByRole('columnheader', { name: 'Sổ sách', exact: true }).count(), 0)
  assert.equal(await blind.list.getByRole('checkbox').count(), 0)
  assert.equal(await blind.list.getByRole('button', { name: /^Xác nhận khớp lô/ }).count(), 0)
  await blind.context.close()
  console.log('PASS Blind counting never reveals book quantities or differences in the summary')

  const draft = await fixture({ draft: true })
  assert.deepEqual(await draft.quantity('kg').locator('td:not(.stocktake-selection-cell)').allTextContents(), ['3.700 kg', 'Chưa đếm', '—', '—'])
  await draft.context.close()
  console.log('PASS Draft does not claim a completed comparison or treat uncounted lots as shortages')

  const grouped = await fixture({ grouped: true })
  assert.equal(await grouped.page.locator('.stocktake-overview-card').first().locator('dd').innerText(), '23/25')
  assert.equal(await grouped.page.locator('.stocktake-overview-card').count(), 4)
  assert.equal(await grouped.list.locator('.stocktake-product-group').count(), 10)
  await grouped.context.close()
  console.log('PASS 25 products / 38 lots: a product is complete only when every lot has a valid, non-stale count')

  const done = await fixture({ approved: true })
  const product = done.list.locator('.stocktake-product-group')
  assert.equal(await product.count(), 1)
  assert.equal(await product.locator(':scope > tr.stocktake-lot-row').count(), 7)
  assert.equal(await product.locator(':scope > tr.stocktake-lot-row').locator('td:nth-child(4)').filter({ hasText: /^0$/ }).count(), 6)
  assert.equal(await product.locator(':scope > tr.stocktake-lot-row').locator('td:nth-child(4)').filter({ hasText: /^-3$/ }).count(), 1)
  assert.deepEqual(await product.locator('.stocktake-product-row > td').allTextContents().then(cells => cells.slice(1)), ['613 chai', '610 chai', '-3', '', '7/7'])
  assert.equal(await done.page.locator('.stocktake-overview-card').first().locator('dd').innerText(), '1/1')
  assert.equal(await done.page.locator('.stocktake-overview-card').nth(1).locator('dd').innerText(), '7/7')
  assert.equal(await done.page.locator('.stocktake-overview-card').nth(3).locator('dd').innerText(), '-255.300 đ')
  assert.equal(await done.page.getByRole('progressbar', { name: 'Tiến độ kiểm kê' }).getAttribute('value'), '100')
  assert.equal(await done.page.getByRole('link', { name: 'Xem biến động kho', exact: true }).getAttribute('href'), '/agent/inventory/movements')
  await done.page.getByText('Xem tổng số lượng theo đơn vị', { exact: true }).click()
  if (out) {
    await done.page.locator('.stocktake-summary').screenshot({ path: `${out}/approved-overview.png` })
    await done.list.screenshot({ path: `${out}/approved-product.png` })
  }
  const arrow = product.getByRole('button', { name: 'Chi tiết lô LO-0', exact: true })
  assert.equal(await arrow.innerText(), '', 'The disclosure is an arrow, without a detail text link')
  await arrow.click()
  const expanded = done.page.getByRole('region', { name: 'Thông tin lô LO-0', exact: true })
  await expanded.waitFor()
  assert.equal(await expanded.locator('.stocktake-lot-fields').evaluate(el => getComputedStyle(el).display), 'flex')
  assert.equal(await expanded.locator('..').getAttribute('colspan'), '6')
  const horizontal = await expanded.locator('.stocktake-lot-fields').evaluate(el => {
    const populated = [...el.children].filter(child => child.textContent.trim())
    return populated[1].getBoundingClientRect().left > populated[0].getBoundingClientRect().left
  })
  assert.equal(horizontal, true, 'Expiry, value and reason must lay out horizontally across the row')
  assert.equal(await done.page.locator('.modal-panel').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)')
  if (out) await product.screenshot({ path: `${out}/expanded-lot.png` })
  await arrow.click()
  assert.equal(await expanded.count(), 0)
  await product.locator('.stocktake-product-toggle').click()
  assert.equal(await product.locator('.stocktake-lot-row').count(), 0)
  await product.locator('.stocktake-product-toggle').click()
  await done.page.getByPlaceholder('Lọc theo sản phẩm, mã hoặc số lô...').fill('LO-4')
  assert.equal(await product.locator(':scope > tr.stocktake-lot-row').count(), 1)
  assert.equal(await product.locator('.stocktake-lot-row td').nth(1).innerText(), '38 chai')
  assert.equal(await product.locator('.stocktake-lot-row td').nth(2).innerText(), '35 chai')
  await done.context.close()
  console.log('PASS Approved example: one product, seven lots, 613 vs 610 bottles, six matching lots and a three-bottle shortage; collapse and filtered subtotals work')
  const grain = await fixture({ draft: true, grain: true })
  const bags = grain.list.locator('.stocktake-product-group')
  await bags.getByText('1 bao = 50 kg', { exact: true }).waitFor()
  assert.equal(await bags.locator('.stocktake-product-row td').last().innerText(), '0/4')
  await grain.page.locator('.modal-header').getByRole('button', { name: 'Bắt đầu kiểm kê', exact: true }).waitFor()
  await bags.getByText('≈ 74 bao + 30 kg', { exact: true }).waitFor()
  const lotRows = bags.locator(':scope > tr.stocktake-lot-row')
  assert.equal(await lotRows.count(), 4)
  assert.equal((await lotRows.nth(0).locator('td:not(.stocktake-selection-cell)').nth(1).innerText()).replace(/\s+/g, ' '), '≈ 40 bao 2.000 kg')
  assert.equal((await lotRows.nth(3).locator('td:not(.stocktake-selection-cell)').nth(1).innerText()).replace(/\s+/g, ' '), '≈ 5 bao + 30 kg 280 kg')
  await lotRows.nth(3).getByText('Lô thứ 4', { exact: true }).waitFor()
  await lotRows.nth(3).getByText('Chưa rõ HSD', { exact: true }).waitFor()
  assert.equal(await lotRows.locator('td:nth-child(3)').getByText('Chưa đếm', { exact: true }).count(), 4)
  assert.equal(await lotRows.locator('td:nth-child(4)').filter({ hasText: /^—$/ }).count(), 4)
  if (out) {
    await bags.screenshot({ path: `${out}/grain-product.png` })
    await grain.page.getByText('Xem tổng số lượng theo đơn vị', { exact: true }).click()
    await grain.page.locator('.modal-body').evaluate(el => { el.scrollTop = 0 })
    await grain.page.locator('.modal-panel').screenshot({ path: `${out}/tree-popup.png` })
  }
  assert.deepEqual(grain.errors, [])
  await grain.context.close()
  console.log('PASS Reference quantities: 3,730 kg = 74 bags + 30 kg; 280 kg = 5 bags + 30 kg, unknown lot/expiry and uncounted values remain explicit')

  const measured = await fixture({ grain: true })
  const firstLot = measured.list.locator('.stocktake-lot-row').first()
  const countInput = firstLot.getByRole('spinbutton').first()
  assert.equal(await firstLot.getByRole('spinbutton').count(), 1, 'Whole-bag lots hide the loose kg input')
  const partialLot = measured.list.locator('.stocktake-lot-row').last()
  assert.equal(await partialLot.getByRole('spinbutton').count(), 2, 'A lot with 30 loose kg shows both inputs')
  const looseInput = partialLot.getByRole('spinbutton').nth(1)
  await countInput.fill('39')
  await firstLot.getByRole('combobox').selectOption('DAMAGED')
  assert.equal(await firstLot.locator('td:not(.stocktake-selection-cell)').nth(3).innerText(), '−1 bao\n−50 kg')
  await firstLot.locator('.stocktake-line-status').getByText('Thiếu hàng', { exact: true }).waitFor()
  await countInput.fill('40')
  await firstLot.locator('.stocktake-line-status').getByText('Khớp', { exact: true }).waitFor()
  await countInput.fill('41')
  await firstLot.locator('.stocktake-line-status').getByText('Thừa hàng', { exact: true }).waitFor()
  await countInput.fill('39')
  await partialLot.getByRole('spinbutton').first().fill('5')
  await looseInput.fill('25')
  await partialLot.getByText('= 275 kg', { exact: true }).waitFor()
  if (out) await measured.page.locator('.modal-panel').screenshot({ path: `${out}/bag-count-status.png` })
  await measured.page.getByRole('button', { name: 'Lưu số đếm (2)', exact: true }).click()
  await measured.page.getByRole('button', { name: 'Lưu số đếm', exact: true }).waitFor()
  assert.equal(measured.saves[0][0].countedQuantity, 1950)
  assert.equal(measured.saves[0][0].reasonCode, 'DAMAGED')
  assert.equal(await countInput.inputValue(), '39')
  assert.equal(await looseInput.inputValue(), '25')
  assert.equal(measured.saves[0].find(c => c.itemId === 'line-3').countedQuantity, 275)
  assert.deepEqual(measured.errors, [])
  await measured.context.close()
  console.log('PASS Bag counts: 39 bags saves 1,950 kg, difference is one bag / 50 kg; loose kg and match/shortage/surplus statuses work')

  const quick = await fixture({ grain: true })
  const quickRows = quick.list.locator('.stocktake-lot-row')
  await quickRows.nth(0).getByRole('button', { name: 'Xác nhận khớp lô DAP-0', exact: true }).click()
  assert.equal(await quickRows.nth(0).getByRole('spinbutton').first().inputValue(), '40')
  assert.equal(quick.saves.length, 0, 'Quick confirmation stays local until Save')
  const matchButton = quickRows.nth(0).getByRole('button', { name: 'Xác nhận khớp lô DAP-0', exact: true })
  assert.equal(await matchButton.getAttribute('aria-pressed'), 'true')
  await matchButton.click()
  assert.equal(await quickRows.nth(0).getByRole('spinbutton').first().inputValue(), '')
  assert.equal(await matchButton.getAttribute('aria-pressed'), 'false')
  await matchButton.click()
  assert.equal(await quickRows.nth(0).getByRole('spinbutton').first().inputValue(), '40')
  assert.equal(await quickRows.nth(0).locator('td').first().getByRole('checkbox').count(), 1)
  assert.equal(await quick.list.locator('.stocktake-product-row td').first().getByRole('checkbox').count(), 1)
  await quickRows.nth(1).getByRole('spinbutton').first().fill('16')
  assert.equal(await quickRows.nth(1).getByRole('checkbox').isDisabled(), true, 'Do not overwrite a manual discrepancy')
  assert.equal(await quickRows.nth(1).getByRole('button', { name: 'Xác nhận khớp lô DAP-1', exact: true }).isDisabled(), true)
  await quickRows.nth(2).getByRole('checkbox').check()
  assert.equal(await quick.list.locator('.stocktake-product-row').getByRole('checkbox').getAttribute('aria-checked'), 'mixed')
  await quick.list.locator('.stocktake-product-row').getByRole('checkbox').check()
  if (out) await quick.page.locator('.modal-panel').screenshot({ path: `${out}/quick-select.png` })
  await quick.page.getByRole('button', { name: 'Xác nhận khớp (2)', exact: true }).click()
  assert.equal(await quickRows.nth(1).getByRole('spinbutton').first().inputValue(), '16')
  assert.equal(await quickRows.nth(2).getByRole('spinbutton').first().inputValue(), '12')
  assert.equal(await quickRows.nth(3).getByRole('spinbutton').first().inputValue(), '5')
  assert.equal(await quickRows.nth(3).getByRole('spinbutton').nth(1).inputValue(), '30')
  const bulkMatchButton = quickRows.nth(3).getByRole('button', { name: /^Xác nhận khớp lô/ })
  await bulkMatchButton.click()
  assert.equal(await quickRows.nth(3).getByRole('spinbutton').first().inputValue(), '', 'Undo also works after batch confirmation')
  await bulkMatchButton.click()
  assert.equal(await quickRows.nth(3).getByRole('spinbutton').nth(1).inputValue(), '30')
  if (out) await quick.page.locator('.modal-panel').screenshot({ path: `${out}/quick-match.png` })
  await quick.page.getByRole('button', { name: 'Lưu số đếm (4)', exact: true }).click()
  await quick.page.getByRole('button', { name: 'Lưu số đếm', exact: true }).waitFor()
  assert.deepEqual(quick.saves[0].map(c => c.countedQuantity), [2000, 800, 600, 280])
  assert.equal(await matchButton.isDisabled(), true, 'Undo only applies to unsaved confirmations')
  assert.deepEqual(quick.errors, [])
  await quick.context.close()

  const bulk = await fixture({ fresh: true })
  await openAllProducts(bulk.list)
  assert.equal(await bulk.list.getByRole('checkbox', { name: 'Chọn lô LO-4', exact: true }).isDisabled(), true)
  await bulk.page.getByRole('checkbox', { name: 'Chọn các lô chưa đếm trên trang', exact: true }).check()
  await bulk.page.getByRole('button', { name: 'Xác nhận khớp (9)', exact: true }).waitFor()
  await bulk.page.getByRole('button', { name: 'Trang 2', exact: true }).click()
  await bulk.page.getByRole('checkbox', { name: 'Chọn các lô chưa đếm trên trang', exact: true }).check()
  await bulk.page.getByRole('button', { name: 'Xác nhận khớp (19)', exact: true }).click()
  await bulk.page.getByRole('button', { name: 'Lưu số đếm (19)', exact: true }).click()
  await bulk.page.getByRole('button', { name: 'Lưu số đếm', exact: true }).waitFor()
  assert.equal(bulk.saves[0].length, 19)
  assert.equal(bulk.saves[0].some(c => c.itemId === 'line-4'), false)
  assert.equal(bulk.saves[0].find(c => c.itemId === 'line-3').countedQuantity, 50, 'Mixed-unit lots use their own book quantity')
  assert.deepEqual(bulk.errors, [])
  await bulk.context.close()

  const readOnly = await fixture({ grain: true, readOnly: true })
  assert.equal(await readOnly.list.getByRole('checkbox').count(), 0)
  assert.equal(await readOnly.list.getByRole('button', { name: /^Xác nhận khớp lô/ }).count(), 0)
  await readOnly.context.close()
  console.log('PASS Quick match: individual/product/page selection, cross-page batch save, partial bags, manual-count protection, stale exclusion and read-only/blind permissions')
} finally { await browser.close() }
