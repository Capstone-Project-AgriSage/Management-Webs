import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'

// FLOW_2 §8 (2026-12-04): an OPEN incident stops dispatch; a short delivery says to change lots; the "Xử lý" dialog offers
// only the resolutions the API accepts; damaged goods are written off in one step ("Xuất hủy hàng hỏng"). Every API
// request is intercepted; no live store is reached.
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL })
const base = process.env.UI_TEST_URL || 'http://127.0.0.1:5175'
const failures = []
const screenshotDir = process.env.UI_SCREENSHOT_DIR
if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
let checks = 0
const pass = message => { checks++; console.log('PASS ' + message) }

const ago = minutes => new Date(Date.now() - minutes * 60_000).toISOString()
const driver = { userId: 'driver-1', fullName: 'Lê Văn Tài', phoneNumber: '0909000111' }
const OWNER_PERMISSIONS = ['DELIVERIES.READ', 'DELIVERIES.DISPATCH', 'DELIVERIES.CANCEL', 'DELIVERY_ATTEMPTS.READ', 'DELIVERY_INCIDENTS.READ',
  'DELIVERY_INCIDENTS.RESOLVE', 'STOCK_ADJUSTMENTS.CREATE', 'ORDERS.READ', 'INVENTORY.READ']

const allocation = (id, lotId, lotNumber, allocated, over = {}) => ({ id, inventoryLotId: lotId, lotNumber, expiryDate: '2027-06-30',
  allocatedBaseQuantity: allocated, deliveredBaseQuantity: 0, releasedBaseQuantity: 0, status: 'ALLOCATED', ...over })

const delivery = (over = {}) => ({
  id: 'd-1', deliveryNumber: 'DL-20261204-0001', orderId: 'o-1', orderNumber: 'OD-20261204-0001', status: 'RETRY_PENDING',
  assignedTo: driver, deliveryAddress: { recipientName: 'Nguyễn Văn An', recipientPhone: '0901234567', addressLine: 'Ấp 3', ward: null,
    district: 'Thới Lai', province: 'Cần Thơ', latitude: null, longitude: null },
  scheduledAt: ago(300), dispatchedAt: ago(250), completedAt: null, note: null, createdBy: 'owner', createdAt: ago(400), cancelledBy: null,
  cancelledAt: null, cancelReason: null, cashRefund: null,
  items: [{ id: 'i-1', orderItemId: 'oi-1', sku: 'PB-01', productName: 'Phân bón NPK', packagingName: 'Bao 25kg', plannedQuantity: 10,
    plannedBaseQuantity: 10, deliveredBaseQuantity: 0, cancelledBaseQuantity: 0, remainingBaseQuantity: 10, status: 'PENDING',
    allocations: [allocation('a-1', 'lot-1', 'LOT-A', 10)] }],
  attempts: [{ id: 'att-1', attemptNumber: 1, status: 'FAILED', attemptedBy: driver, startedAt: ago(250), completedAt: ago(240),
    receiverName: null, proofImageUrl: null, failureReasonCode: 'DAMAGED', note: null, saleStockMovementId: null, items: [] }],
  ...over,
})

const incident = (over = {}) => ({ id: 'inc-1', deliveryId: 'd-1', deliveryAttemptId: 'att-1', allocationId: 'a-1', incidentType: 'DAMAGED',
  affectedBaseQuantity: 2, description: 'Tài xế báo hàng hỏng khi giao.', status: 'OPEN', resolutionType: null, resolutionNote: null,
  evidenceImageUrl: null, relatedStockMovementId: null, reportedBy: 'driver-1', reportedAt: ago(240), resolvedBy: null, resolvedAt: null, ...over })

const LOTS = [
  { id: 'lot-1', storeProductId: 'sp-1', sku: 'PB-01', productName: 'Phân bón NPK', lotNumber: 'LOT-A', expiryDate: '2027-06-30', isExpired: false,
    status: 'ACTIVE', quantityOnHand: 15, quantityReserved: 10, quantityAvailable: 5, averageUnitCost: 100000 },
  { id: 'lot-2', storeProductId: 'sp-1', sku: 'PB-01', productName: 'Phân bón NPK', lotNumber: 'LOT-B', expiryDate: '2027-09-30', isExpired: false,
    status: 'ACTIVE', quantityOnHand: 20, quantityReserved: 0, quantityAvailable: 20, averageUnitCost: 100000 },
]

async function session({ role = 'STORE_OWNER', permissions = OWNER_PERMISSIONS, state }) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'delivery-incidents'))
  state.writes = []
  await context.route('**/api/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (!path.startsWith('/api/')) return route.continue()
    if (path === '/api/realtime/negotiate') return route.abort()
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {})
    const paged = (items = []) => ({ items, page: 1, pageSize: 20, totalCount: items.length, totalPages: 1 })
    if (request.method() !== 'GET') {
      const body = request.postData() ? JSON.parse(request.postData()) : null
      state.writes.push({ method: request.method(), path, body })
      if (path === '/api/deliveries/d-1/receive-remainder') {
        const line = state.delivery.items[0]
        state.delivery = { ...state.delivery, status: 'CANCELLED', stockReturnedAt: ago(0), cancelledAt: ago(0), cancelReason: body.reason,
          items: [{ ...line, cancelledBaseQuantity: 10, remainingBaseQuantity: 0, status: 'CANCELLED',
            allocations: [allocation('a-1', 'lot-1', 'LOT-A', 10, { releasedBaseQuantity: 10, status: 'RELEASED' })] }] }
        return json(state.delivery)
      }
      if (path === '/api/deliveries/d-1/incidents/inc-1/write-off') {
        state.incidents = [incident({ status: 'RESOLVED', resolutionType: 'REPLACE_GOODS', resolvedAt: ago(0) })]
        return json(state.incidents[0])
      }
      if (path === '/api/deliveries/d-1/incidents/inc-1/resolve') {
        state.incidents = [incident({ status: 'RESOLVED', resolutionType: body.resolutionType, resolutionNote: body.resolutionNote ?? null })]
        return json(state.incidents[0])
      }
      failures.push(`Unexpected write ${request.method()} ${path}`)
      return route.abort()
    }
    if (path === '/api/auth/me') return json({ id: 'me', fullName: 'Chủ cửa hàng', role, status: 'ACTIVE' })
    if (path === '/api/me/permissions') return json({ permissions })
    if (path.endsWith('/unread-count')) return json({ count: 0 })
    if (path === '/api/deliveries/d-1') return json(state.delivery)
    if (path === '/api/deliveries/d-1/incidents') return json(state.incidents)
    if (path === '/api/orders/o-1') return json({ id: 'o-1', items: [{ id: 'oi-1', storeProductId: 'sp-1' }] })
    if (path === '/api/inventory/lots') return json(paged(LOTS))
    return json(paged([]))
  })
  const page = await context.newPage()
  page.on('pageerror', error => failures.push(`Page error: ${error.message}`))
  await page.goto(`${base}/${role === 'SALES_STAFF' ? 'sales' : 'agent'}/deliveries?open=d-1`)
  await page.getByText('DL-20261204-0001').first().waitFor()
  return { context, page }
}

const shot = async (page, name) => { if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `${name}.png`), fullPage: true }) }

try {
  // 1. An OPEN damaged incident stops dispatch and offers the write-off.
  const state = { delivery: delivery(), incidents: [incident()] }
  const owner = await session({ state })
  const dispatch = owner.page.getByRole('button', { name: 'Xuất phát lại' })
  await dispatch.waitFor()
  assert.ok(await dispatch.isDisabled(), 'dispatch is disabled while an incident is open')
  await owner.page.getByText('Còn sự cố chưa xử lý').waitFor()
  pass('An open incident disables dispatch and says why')

  // 2. "Xử lý" offers no "Giao lại" for damaged goods and needs a reason for "Không cần xử lý".
  await owner.page.getByRole('button', { name: 'Xử lý', exact: true }).click()
  const select = owner.page.locator('#resolution-type')
  await select.waitFor()
  const options = await select.locator('option').allInnerTexts()
  assert.ok(!options.includes('Giao lại'), `no retry for damaged goods: ${options}`)
  assert.ok(!options.includes('Đổi hàng') && !options.includes('Hủy hàng'), 'stock resolutions go through the write-off')
  assert.ok(!options.includes('Hủy phần còn lại'), 'cancel remainder only after the delivery is cancelled')
  await select.selectOption('NO_ACTION')
  const confirm = owner.page.getByRole('button', { name: 'Xác nhận xử lý' })
  assert.ok(await confirm.isDisabled(), 'a reason is required')
  await owner.page.locator('#resolution-note').fill('Khách đồng ý nhận hàng móp')
  assert.ok(!(await confirm.isDisabled()))
  await shot(owner.page, 'incident-resolve-dialog')
  await owner.page.getByRole('button', { name: 'Hủy', exact: true }).last().click()
  pass('The resolve dialog offers only accepted resolutions and requires a reason for "Không cần xử lý"')

  // 3. The write-off: same lot has 5 free → replaced from the same lot; picking LOT-B sends it; lot and quantity come from
  // the incident, so they are not sent.
  await owner.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).click()
  await owner.page.getByText('Lô LOT-A còn 5 đơn vị rảnh').waitFor()
  const replacement = owner.page.locator('#write-off-replacement')
  assert.deepEqual(await replacement.locator('option').allInnerTexts(),
    ['Tự động (cùng lô nếu còn hàng rảnh)', 'Lô LOT-B · HSD 30/09/2027 · rảnh 20'])
  await replacement.selectOption('lot-2')
  await owner.page.getByText('Lô LOT-B sẽ thay 2 đơn vị').waitFor()
  await owner.page.locator('#write-off-note').fill('Bao rách')
  await shot(owner.page, 'incident-write-off')
  state.delivery = delivery({ items: [{ ...delivery().items[0], allocations: [allocation('a-1', 'lot-1', 'LOT-A', 10, { releasedBaseQuantity: 2 }), allocation('a-2', 'lot-2', 'LOT-B', 2)] }] })
  await owner.page.getByRole('button', { name: 'Xác nhận xuất hủy' }).click()
  await owner.page.getByText('Đã xuất hủy hàng hỏng và đóng sự cố').waitFor()
  assert.deepEqual(state.writes, [{ method: 'POST', path: '/api/deliveries/d-1/incidents/inc-1/write-off',
    body: { allocationId: null, baseQuantity: null, replacementLotId: 'lot-2', note: 'Bao rách' } }])
  await owner.page.getByText('Đã xử lý: Đổi hàng').waitFor()
  await owner.page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent?.includes('Xuất phát lại') && !b.disabled))
  pass('The write-off sends the replacement lot only, then the incident is resolved and dispatch is enabled again')
  await owner.context.close()

  // 4. A delivery short after a write-off without replacement says to change lots; dispatch waits.
  const shortState = {
    delivery: delivery({ items: [{ ...delivery().items[0], allocations: [allocation('a-1', 'lot-1', 'LOT-A', 10, { releasedBaseQuantity: 2 })] }] }),
    incidents: [incident({ status: 'RESOLVED', resolutionType: 'WRITE_OFF' })],
  }
  const short = await session({ state: shortState })
  await short.page.getByText('Phiếu đang thiếu hàng: Phân bón NPK').waitFor()
  assert.ok(await short.page.getByRole('button', { name: 'Xuất phát lại' }).isDisabled())
  pass('A short delivery disables dispatch and points to "Đổi lô"')
  await short.context.close()

  // 5. While the goods are on the road the write-off waits; a refused customer may be retried.
  const roadState = { delivery: delivery({ status: 'OUT_FOR_DELIVERY' }), incidents: [incident({ incidentType: 'OTHER', affectedBaseQuantity: null, allocationId: null })] }
  const road = await session({ state: roadState })
  await road.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).click()
  await road.page.getByText('Hàng còn trên xe').waitFor()
  assert.ok(await road.page.getByRole('button', { name: 'Xác nhận xuất hủy' }).isDisabled())
  await road.page.getByRole('button', { name: 'Hủy', exact: true }).last().click()
  await road.page.getByRole('button', { name: 'Xử lý', exact: true }).click()
  const roadOptions = await road.page.locator('#resolution-type option').allInnerTexts()
  assert.ok(roadOptions.includes('Giao lại') && !roadOptions.includes('Mang về kho'), `OTHER on the road: ${roadOptions}`)
  pass('On the road the write-off waits; an OTHER incident may be retried but not brought back yet')
  await road.context.close()

  // 6. Goods already issued (2026-12-24): the store receives them back first, then writes the damaged ones off.
  const issued = { issueStockMovementId: 'sm-1', stockReturnedAt: null }
  const issuedState = { delivery: delivery(issued), incidents: [incident()] }
  const back = await session({ state: issuedState })
  await back.page.getByRole('button', { name: 'Nhận hàng về kho trước' }).waitFor()
  assert.equal(await back.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).count(), 0)
  await back.page.getByRole('button', { name: 'Xử lý', exact: true }).click()
  assert.deepEqual(await back.page.locator('#resolution-type option').allInnerTexts(), ['Không cần xử lý', 'Khác'])
  await back.page.getByRole('button', { name: 'Hủy', exact: true }).last().click()
  await back.page.getByRole('button', { name: 'Nhận hàng về kho trước' }).click()
  await back.page.locator('#cancel-reason').fill('Tài xế mang hàng về')
  await back.page.getByRole('button', { name: 'Đã nhận đủ hàng thực tế về kho' }).click()
  await back.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).click()
  await back.page.getByText('đã nhận về kho 10').waitFor()
  await back.page.getByText('dùng hàng lành cùng lô, lập phiếu giao mới').waitFor()
  await shot(back.page, 'incident-write-off-received')
  await back.page.getByRole('button', { name: 'Xác nhận xuất hủy' }).click()
  await back.page.getByText('Đã xử lý: Đổi hàng').waitFor()
  assert.deepEqual(issuedState.writes.map(w => w.path), ['/api/deliveries/d-1/receive-remainder', '/api/deliveries/d-1/incidents/inc-1/write-off'])
  pass('Issued goods are received back first, then the damaged ones can be written off')
  await back.context.close()

  // 7. Damaged goods the store takes back do not leave again; an incident without lot and quantity points to an adjustment.
  const takenBack = await session({ state: { delivery: delivery(issued), incidents: [incident({ status: 'RESOLVED', resolutionType: 'RETURN_TO_STORE' })] } })
  await takenBack.page.getByText('Hàng hỏng phải mang về kho').waitFor()
  assert.ok(await takenBack.page.getByRole('button', { name: 'Xuất phát lại' }).isDisabled())
  await takenBack.context.close()
  const unnamed = await session({ state: { delivery: delivery({ issueStockMovementId: 'sm-1', stockReturnedAt: ago(5), status: 'CANCELLED' }),
    incidents: [incident({ allocationId: null, affectedBaseQuantity: null })] } })
  await unnamed.page.getByText('Sự cố chưa ghi lô và số lượng').waitFor()
  assert.equal(await unnamed.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).count(), 0)
  pass('Damaged goods taken back do not leave again; an incident without a lot is not offered the write-off')
  await unnamed.context.close()

  // 8. Without STOCK_ADJUSTMENTS.CREATE the write-off is not offered.
  const salesState = { delivery: delivery(), incidents: [incident()] }
  const sales = await session({ role: 'SALES_STAFF', permissions: OWNER_PERMISSIONS.filter(p => p !== 'STOCK_ADJUSTMENTS.CREATE'), state: salesState })
  await sales.page.getByRole('button', { name: 'Xử lý', exact: true }).waitFor()
  assert.equal(await sales.page.getByRole('button', { name: 'Xuất hủy hàng hỏng' }).count(), 0)
  pass('Without the stock adjustment permission there is no write-off button')
  await sales.context.close()
} catch (error) {
  failures.push(error.stack || String(error))
} finally {
  await browser.close()
}

if (failures.length) {
  console.error(failures.join('\n'))
  process.exit(1)
}
console.log(`Delivery incident checks passed (${checks})`)
