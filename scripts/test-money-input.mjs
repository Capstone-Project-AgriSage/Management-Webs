import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const { chromium } = await import(process.env.UI_PLAYWRIGHT_MODULE ? pathToFileURL(process.env.UI_PLAYWRIGHT_MODULE).href : 'playwright')
const browser = await chromium.launch({ headless: true, channel: process.env.UI_BROWSER_CHANNEL || 'msedge' })
try {
  const page = await browser.newPage()
  await page.route('**/api/**', route => route.fulfill({ json: {} }))
  await page.goto((process.env.UI_TEST_URL || 'http://127.0.0.1:5189') + '/scripts/fixtures/money-input.html')
  const input = page.getByRole('textbox', { name: 'Tiền kiểm thử' })
  await input.pressSequentially('123456789')
  assert.equal(await input.inputValue(), '123.456.789')
  assert.equal(await page.getByTestId('raw-money').textContent(), '123456789')
  await input.press('Backspace')
  assert.equal(await input.inputValue(), '12.345.678')
  for (const value of ['-100', '12,5', '500000.0000', 'Infinity']) {
    await input.fill(value)
    assert.equal(await input.inputValue(), '12.345.678', value)
  }
  await input.fill('1.200.000')
  assert.equal(await page.getByTestId('raw-money').textContent(), '1200000')
  await input.fill('')
  await input.pressSequentially('500000')
  assert.equal(await input.inputValue(), '500.000')
  assert.equal(await page.getByTestId('raw-money').textContent(), '500000')
  console.log('PASS: real MoneyInput groups typing/deletion, accepts valid paste and rejects fractions, negatives and non-finite input')
} finally { await browser.close() }
