import { useEffect, useRef, useState } from 'react'
import { replenishmentApi, type ReplenishmentPriority, type StorePlanningProduct } from '@/api/replenishmentApi'
import Select from '@/components/ui/Select'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { formatQtyUnit, unitLabel } from '@/utils/units'
import { packagingLevels, packagingUnitLabel } from '@/utils/packagingHierarchy'
import type { PickedProduct } from './ProductPicker'
import { planningQuantityInput, planningQuantityToBase } from './planningQuantity'
import { stockDisplayUnit } from './stockDisplay'
import { stockApi, type StockSummaryItem } from '@/api/stockApi'
import { quantityDisplay } from '@/utils/quantityDisplay'
import { stockPhysical } from './stockDisplay'
import { replenishmentPriorityLabels } from './replenishmentPriority'

export interface SeasonalRuleLine { product: PickedProduct; target: string; priority: ReplenishmentPriority }
const input = 'w-full h-10 min-w-0 rounded-lg border border-slate-200 px-2 text-sm'

export default function SeasonalRuleProductRow({ line, onChange, onRemove }: {
  line: SeasonalRuleLine; onChange: (line: SeasonalRuleLine) => void; onRemove: () => void
}) {
  const [product, setProduct] = useState<StorePlanningProduct | null>(null)
  const [stock, setStock] = useState<StockSummaryItem | null>(null)
  const [stockFailed, setStockFailed] = useState(false)
  const [failed, setFailed] = useState(false)
  const [ratio, setRatio] = useState(1)
  const [text, setText] = useState(line.target)
  const touched = useRef(false)
  const initialTarget = useRef(line.target)
  useEffect(() => {
    const controller = new AbortController()
    replenishmentApi.product(line.product.storeProductId, controller.signal).then(p => {
      if (controller.signal.aborted) return
      setProduct(p)
      if (!touched.current) {
        const conversion = stockDisplayUnit(p).conversionToBase
        setRatio(conversion)
        setText(planningQuantityInput(initialTarget.current === '' ? null : Number(initialTarget.current), conversion))
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    stockApi.getSummary({ search: line.product.sku, pageSize: 100 }).then(page => {
      if (!controller.signal.aborted) {
        const found = page.items.find(item => item.storeProductId === line.product.storeProductId)
        setStock(found ?? null); setStockFailed(!found)
      }
    }).catch(() => { if (!controller.signal.aborted) setStockFailed(true) })
    return () => controller.abort()
  }, [line.product.storeProductId, line.product.sku])
  const base = line.target === '' ? null : Number(line.target)
  const display = product ? stockDisplayUnit(product) : null
  const levels = packagingLevels(product?.displayPackaging)
  if (display && !levels.some(p => p.conversionToBase === display.conversionToBase)) levels.push(display)
  if (!levels.some(p => p.conversionToBase === 1)) levels.push({ unitCode: line.product.baseUnit, conversionToBase: 1 })
  const valid = line.target === '' || Number.isSafeInteger(base)
  return <tr>
    <th scope="row" className="min-w-48 !whitespace-normal p-3 text-left align-top"><strong>{line.product.productName}</strong>
      <span className="block text-xs font-normal text-slate-500">{line.product.sku}</span>
      <PackagingDescription packaging={product?.displayPackaging} baseUnit={line.product.baseUnit} />
    <div className="mt-2 max-w-40"><Select aria-label={`Mức ưu tiên ${line.product.productName}`} className={input} value={line.priority}
      onChange={e => onChange({ ...line, priority: e.target.value as ReplenishmentPriority })}>
      {Object.entries(replenishmentPriorityLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </Select></div></th>
    <td className="p-3 align-top text-sm">{stock ? quantityDisplay({ value: stock.onHandBaseQuantity, baseUnit: stock.baseUnit,
      packaging: stock.displayPackaging, physical: stockPhysical(stock, 'onHand'), intent: 'physical' }).primary : stockFailed ? 'Không tải được' : 'Đang tải…'}</td>
    <td className="min-w-64 p-3 align-top"><div className="grid grid-cols-[minmax(9rem,1fr)_7rem] items-center gap-2">
      <input aria-label={`Tồn mục tiêu ${line.product.productName}`} aria-invalid={!valid} className={`${input} flex-1`} type="number" min={0} step="any" placeholder="Theo mức thường" value={text}
        onChange={e => {
          const value = e.target.value
          touched.current = true
          setText(value)
          const quantity = value === planningQuantityInput(base, ratio) ? base : planningQuantityToBase(value, ratio)
          onChange({ ...line, target: value.trim() === '' ? '' : quantity == null ? 'invalid' : String(quantity) })
        }} />
      <Select aria-label={`Đơn vị tồn mục tiêu ${line.product.productName}`} className={input} value={ratio} disabled={!valid}
        onChange={e => { touched.current = true; const next = Number(e.target.value); setRatio(next); setText(planningQuantityInput(base, next)) }}>
        {levels.map(level => <option key={level.conversionToBase} value={level.conversionToBase}>{packagingUnitLabel(level)}</option>)}
      </Select>
    </div>
      {base != null && Number.isSafeInteger(base) && ratio !== 1 && <p className="mt-1 text-xs text-slate-500">≈ {formatQtyUnit(base, line.product.baseUnit)}</p>}
      {failed && <p className="mt-1 text-xs text-amber-700">Không tải được quy cách, đang dùng đơn vị gốc.</p>}
      {!valid && <p className="mt-1 text-xs text-rose-700">Nhập số không âm, quy đổi thành số nguyên {unitLabel(line.product.baseUnit)}.</p>}
    </td>
    <td className="p-3 text-right align-top"><button type="button" aria-label={`Bỏ ${line.product.productName}`} className="text-rose-700" onClick={onRemove}>Bỏ</button></td>
  </tr>
}
