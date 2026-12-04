import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

async function moduleSource(path, replacements = {}) {
 const source = await readFile(new URL(path, import.meta.url), 'utf8')
 let js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText
 for (const [from, to] of Object.entries(replacements)) js = js.replaceAll(from, to)
 return 'data:text/javascript;base64,' + Buffer.from(js).toString('base64')
}
const date = await moduleSource('../src/utils/date.ts')
const units = await moduleSource('../src/utils/units.ts', { "'./date'": `'${date}'` })
const helper = await moduleSource('../src/utils/quantityDisplay.ts', { "'./units.ts'": `'${units}'` })
const { quantityDisplay: display } = await import(helper)
const bag = { unitCode: 'BAG', conversionToBase: 50 }
const params = { value: 3559, baseUnit: 'KG', packaging: bag, intent: 'physical' }
assert.deepEqual(display({ ...params, physical: { confirmed: true, whole: 70, loose: 59 } }), { primary: '70 bao + 59 kg lẻ', secondary: 'Tổng 3.559 kg' })
assert.deepEqual(display({ ...params, physical: { confirmed: false, whole: null, loose: null } }), { primary: '3.559 kg', secondary: 'Chưa xác nhận đóng gói' })
assert.equal(display({ ...params, physical: { confirmed: true, whole: 71, loose: 0 } }).primary, '3.559 kg')
assert.deepEqual(display({ value: 1041, baseUnit: 'KG', packaging: bag, intent: 'demand' }), { primary: '1.041 kg', secondary: 'Tương đương 20,82 bao' })
assert.deepEqual(display({ value: 256, baseUnit: 'KG', packaging: { unitCode: 'BAG', conversionToBase: 25 }, intent: 'demand' }), { primary: '256 kg', secondary: 'Tương đương 10,24 bao' })
assert.equal(display({ value: 1050, baseUnit: 'KG', packaging: bag, intent: 'purchase' }).primary, '21 bao')
assert.match(display({ value: 1041, baseUnit: 'KG', packaging: bag, intent: 'purchase' }).secondary, /chưa tròn/)
assert.equal(display({ value: 3559, baseUnit: 'KG', packaging: bag, intent: 'equivalent' }).primary, '≈ 71,18 bao quy đổi')
assert.equal(display({ value: -2, baseUnit: 'BOTTLE' }).primary, '-2 chai')
assert.equal(display({ value: 4750, baseUnit: 'ML', packaging: { unitCode: 'BOTTLE', conversionToBase: 500 }, intent: 'physical', physical: { confirmed: true, whole: 8, loose: 750 } }).primary, '8 chai + 750 ml lẻ')
for (const unit of ['BOTTLE', 'PACK', 'CARTON', 'CAN', 'BOX']) assert.ok(display({ value: 10, baseUnit: unit }).primary.startsWith('10 '))
console.log('PASS quantity semantics: physical counts, unknown state, original demand, intact purchases, historical equivalents and product units')

const { chromium } = await import(pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href)
const browser = await chromium.launch({ headless: true, channel: 'msedge' })
const out = process.env.UI_SCREENSHOT_DIR
if (out) await mkdir(out, { recursive: true })
const paged = items => ({ items, page: 1, pageSize: 10, totalCount: items.length, totalPages: 1 })
const packaging = { confirmed: true, wholePackageCount: 70, looseBaseQuantity: 59, reservedWholePackageCount: 2,
 reservedLooseBaseQuantity: 7, unreservedWholePackageCount: 68, unreservedLooseBaseQuantity: 52,
 availableWholePackageCount: 60, availableLooseBaseQuantity: 9, unverifiedBaseQuantity: 0 }
const stock = { storeProductId: 'sp', sku: 'NPK', productName: 'NPK thực tế', baseUnit: 'KG', displayPackaging: bag,
 packaging, onHandBaseQuantity: 3559, reservedBaseQuantity: 107, availableBaseQuantity: 3452,
 sellableAvailableBaseQuantity: 3009, stockValue: 44487500, isLowStock: true, minStockLevelBase: 4300, lotCount: 2, nearestExpiryDate: null }
const planning = { ...stock, targetBaseQuantity: 1041, sellableBaseQuantity: 3009, suggestedBaseQuantity: 1050, pendingBaseQuantity: 100,
 purchaseUnit: 'BAG', purchaseConversionToBase: 50, purchasePackagingId: 'bag', suggestedPurchaseQuantity: 21,
 priority: 'HIGH', reasonCodes: [], seasons: [], forecast: [], warnings: [], dataStatus: 'SUFFICIENT', leadTimeDays: 7, observedDays: 30, saleDays: 10 }
try {
 for (const mobile of [false, true]) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1600, height: 1000 } })
  await context.addInitScript(() => localStorage.setItem('agrisage_token', 'quantity-test'))
  await context.route('**/api/**', async route => {
   const path = new URL(route.request().url()).pathname
   const json = value => route.fulfill({ json: value })
   if (path.includes('/realtime/')) return route.abort()
   if (path === '/api/auth/me') return json({ id: 'owner', role: 'STORE_OWNER', status: 'ACTIVE', fullName: 'Owner' })
   if (path === '/api/me/permissions') return json({ role: 'STORE_OWNER', permissions: ['INVENTORY.READ', 'INVENTORY.MANAGE', 'REPORTS.READ', 'REPLENISHMENT.READ'] })
   if (path.endsWith('/unread-count')) return json({ count: 0 })
   if (path === '/api/catalog/categories') return json([])
   if (path === '/api/reports/inventory-valuation') return json({ rows: [], byCategory: [], totals: { stockValue: 0, expiredValue: 0 } })
   if (path === '/api/inventory/stock-summary') return json(paged([
    { ...stock, storeProductId: 'bottle', sku: 'CHAI', productName: 'Amistar chai', baseUnit: 'BOTTLE', displayPackaging: null, packaging: null, onHandBaseQuantity: 613, reservedBaseQuantity: 0, availableBaseQuantity: 613, sellableAvailableBaseQuantity: 613 },
    stock, { ...stock, storeProductId: 'old', sku: 'OLD', productName: 'Lô cũ chưa đếm', sellableAvailableBaseQuantity: 0,
     packaging: { ...packaging, confirmed: false, wholePackageCount: null, looseBaseQuantity: null, availableWholePackageCount: null, availableLooseBaseQuantity: null, unverifiedBaseQuantity: 3559 } }]))
   if (path === '/api/inventory/alerts') return json(paged([{ ...stock, type: 'LOW_STOCK', inventoryLotId: null, onHandBaseQuantity: 3559 }]))
   if (path.includes('/api/inventory/replenishment/')) return json({ ...paged([planning]), summary: {}, generatedAt: '2026-12-05T00:00:00+07:00', fromDate: '2026-11-05', toDate: '2026-12-04', horizonDays: 30 })
   if (path === '/api/reports/inventory-movement') {
    const amount = (quantity, value = 0) => ({ quantity, value })
    return json({ fromDate: '2026-12-01', toDate: '2026-12-05', rows: [{ ...stock, openingQuantity: 2511, openingValue: 1, stockIn: amount(1050), returnIn: amount(0), adjustmentIn: amount(0), sale: amount(-2), adjustmentOut: amount(0), reversal: amount(0), closingQuantity: 3559, closingValue: 44487500 }], totals: {} })
   }
   if (path.includes('/stock-card')) return json({ ...stock, fromDate: '2026-12-01', toDate: '2026-12-05', openingBaseQuantity: 2511,
    closingBaseQuantity: 3559, totalInBaseQuantity: 1050, totalOutBaseQuantity: 2, totalCount: 2, totalPages: 1,
    lines: [{ postedAt: '2026-12-05T00:00:00+07:00', movementId: 'move', movementNumber: 'IN-1', movementType: 'STOCK_IN', inBaseQuantity: 1050, outBaseQuantity: 0, balanceBaseQuantity: 3561, unitCost: 12500, reference: null },
     { postedAt: '2026-12-05T01:00:00+07:00', movementId: 'sale', movementNumber: 'OUT-1', movementType: 'SALE', inBaseQuantity: 0, outBaseQuantity: 2, balanceBaseQuantity: 3559, unitCost: 12500, reference: null }] })
   return json(paged([]))
  })
  const page = await context.newPage()
  page.on('pageerror', e => { throw e })
  const base = process.env.UI_TEST_URL || 'https://agrisage.test'
  await page.goto(base + '/agent/inventory')
  const row = page.getByRole('row').filter({ hasText: 'NPK thực tế' })
  await row.getByText('70 bao + 59 kg lẻ', { exact: true }).waitFor()
  for (const text of ['2 bao + 7 kg lẻ', '68 bao + 52 kg lẻ', '60 bao + 9 kg lẻ']) assert.ok((await row.innerText()).includes(text))
  const old = page.getByRole('row').filter({ hasText: 'Lô cũ chưa đếm' })
  assert.ok(!(await old.innerText()).includes('71 bao'))
  if (out) await page.screenshot({ path: `${out}/stock-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  await page.goto(base + '/agent/inventory?tab=alerts')
  await page.getByRole('columnheader', { name: 'Ngưỡng cảnh báo' }).waitFor()
  await page.getByText('Tổng bán được tối thiểu', { exact: true }).waitFor()
  await page.goto(base + '/agent/inventory/planning?section=suggestions')
  await page.getByText('Tương đương 20,82 bao', { exact: true }).first().waitFor()
  assert.ok((await page.locator('body').innerText()).includes('1.041 kg'))
  if (out) await page.screenshot({ path: `${out}/target-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  await page.goto(base + '/agent/inventory?section=reports')
  await page.getByText('≈ 71,18 bao quy đổi', { exact: true }).first().waitFor()
  assert.ok((await page.locator('body').innerText()).includes('3.559 kg'))
  if (out) await page.screenshot({ path: `${out}/movement-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  await page.goto(base + '/agent/inventory/history?tab=card&storeProductId=sp')
  await page.getByRole('columnheader', { name: 'Tồn sau giao dịch' }).waitFor()
  await page.getByText('≈ 71,18 bao quy đổi', { exact: true }).first().waitFor()
  assert.ok((await page.locator('body').innerText()).includes('1.050 kg'))
  if (out) await page.screenshot({ path: `${out}/card-${mobile ? 'mobile' : 'desktop'}.png`, fullPage: true })
  await context.close()
  console.log(`PASS ${mobile ? 'mobile' : 'desktop'} actual/reserved/unreserved/sellable quantities, unknown legacy, threshold labels and original target demand`)
 }
} finally { await browser.close() }
