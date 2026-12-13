import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

const source = readFileSync(new URL('../src/utils/money.ts', import.meta.url), 'utf8')
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const money = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
const cases = [[3533128.571429, '3.533.129 đ'], [74195700, '74.195.700 đ'], [0, '0 đ'], [0.49, '0 đ'], [-0.49, '0 đ'], [0.5, '1 đ'], [-0.5, '-1 đ'], [-3533128.571429, '-3.533.129 đ'], [999.5, '1.000 đ']]
for (const name of ['formatCurrency', 'formatVnd', 'formatUnitCost', 'formatVndShort']) {
  for (const [value, expected] of cases) assert.equal(money[name](value), expected, `${name}(${value})`)
}
// Format each value only after calculating. Summing displayed WAC would inflate this lot by 9 dong.
const lot = { quantity: 21, stockValue: 74195700, averageCost: 74195700 / 21 }
const before = structuredClone(lot)
assert.equal(money.formatCurrency(lot.averageCost), '3.533.129 đ')
assert.equal(money.formatCurrency(lot.stockValue), '74.195.700 đ')
assert.deepEqual(lot, before)
assert.equal(money.formatCurrency(0.4 + 0.4), '1 đ')
console.log('VND display, negative/midpoint rounding and raw total preservation passed')
