import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

// Disposable local --seed-debt-demo only. One real cash receipt.
const origin = 'http://127.0.0.1:50950'
const output = path.resolve(process.env.SYNC_DIR || '../debt-review')
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const startedAt = Date.now()
const browser = await chromium.launch({ channel: process.env.UI_BROWSER_CHANNEL, headless: true })
async function openClient(farmer) {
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
  await page.locator('input[type=text]').first().fill(farmer ? '0900000001' : 'demo.owner@agrisage.demo')
  await page.locator('input[type=password]').fill(process.env.DebtDemo__Password)
  await page.locator('button[type=submit]').first().click()
  await page.waitForURL(url => !url.pathname.includes('login'))
  return page
}


try {
  const owner = await openClient(false)
  const farmer = await openClient(true)
  await farmer.goto(origin + '/debt')
  const summary = farmer.getByRole('region', { name: 'Tổng quan công nợ' })
  await summary.getByText(/3[.]000[.]000/).first().waitFor()
  await summary.getByText(/17[.]000[.]000/).first().waitFor()
  await owner.goto(origin + '/agent/counter-sales')
  await owner.getByText('Khách quen', { exact: true }).first().click()
  await owner.getByPlaceholder('Tìm theo tên hoặc số điện thoại...').fill('0900000001')
  await owner.getByText('Nông dân demo - bình thường', { exact: true }).first().click()
  await owner.getByRole('button', { name: /Thu nợ · 3[.]000[.]000/ }).click()
  await owner.locator('#cash-amount').fill('250000')
  await owner.getByText(/Thu lãi 0 đ · Thu gốc 250.000 đ/).waitFor()
  await farmer.screenshot({ path: path.join(output,'farmer-before.png') })
  await owner.screenshot({ path: path.join(output,'owner-preview.png') })
  console.log('WEB_READY balance=3000000 available=17000000')
  const log = path.join(output, 'device.log')
  const ready = () => {
    if (!fs.existsSync(log) || fs.statSync(log).mtimeMs < startedAt) return false
    const device = fs.readFileSync(log, 'utf8')
    return device.includes('SYNC_READY balance=3000000') && !/SYNC_UPDATED|All tests passed|Some tests failed/.test(device)
  }
  for (let i=0; i<480 && !ready(); i++) await new Promise(resolve => setTimeout(resolve,500))
  assert.ok(ready(), 'Android not ready, no cash posted')
  const start = Date.now()
  await owner.getByRole('button', { name: 'Xác nhận thu tiền' }).click()
  await owner.getByText(/Thu nợ · 2.750.000/).first().waitFor()
  console.log('OWNER_UPDATED balance=2750000 elapsedMs='+ (Date.now()-start))
  await owner.screenshot({ path: path.join(output,'owner-after.png') })
  await summary.getByText(/2[.]750[.]000/).first().waitFor()
  await summary.getByText(/17[.]250[.]000/).first().waitFor()
  await farmer.getByText(/250[.]000/).filter({hasNotText:/17[.]250/}).first().waitFor()
  console.log('FARMER_UPDATED balance=2750000 available=17250000 elapsedMs='+(Date.now()-start))
  await farmer.screenshot({ path: path.join(output,'farmer-after.png'),fullPage:true })
} finally {
  await browser.close()
}
