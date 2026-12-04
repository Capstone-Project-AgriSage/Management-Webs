import { useEffect, useState } from 'react'
import { ApiError, describeError } from '@/api/client'
import { replenishmentApi, type ReplenishmentMethod, type StorePlanningProduct } from '@/api/replenishmentApi'
import { suppliersApi, type Supplier } from '@/api/suppliersApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Select from '@/components/ui/Select'
import { useToast } from '@/context/ToastContext'
import { unitLabel } from '@/utils/units'
import { stockDisplayUnit } from './stockDisplay'
import { planningQuantityInput, planningQuantityToBase } from './planningQuantity'

const input = 'w-full h-10 rounded-lg border border-slate-200 px-3 text-sm focus:ring-1 focus:ring-emerald-500'
export default function PlanningSettingsModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { showToast } = useToast()
  const [product, setProduct] = useState<StorePlanningProduct | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [supplierStatus, setSupplierStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  const [method, setMethod] = useState<ReplenishmentMethod>('MIN_MAX')
  const [values, setValues] = useState({
    minimum: '', target: '', lead: '7', safety: '0', coverage: '14', fallbackMinimum: '',
    supplier: '', enabled: true, maximum: '',
  })
  useEffect(() => {
    const controller = new AbortController()
    replenishmentApi.product(id, controller.signal).then(p => {
      if (controller.signal.aborted) return
      setProduct(p)
      setMethod(p.replenishment.method ?? 'MIN_MAX')
      const ratio = stockDisplayUnit(p).conversionToBase
      setValues({ minimum: planningQuantityInput(p.minStockLevelBase, ratio), target: planningQuantityInput(p.replenishment.targetStockLevelBase, ratio),
        lead: String(p.replenishment.leadTimeDays), safety: planningQuantityInput(p.replenishment.safetyStockBase, ratio),
        coverage: String(p.replenishment.targetCoverageDays), enabled: p.replenishment.enabled,
        fallbackMinimum: planningQuantityInput(p.replenishment.fallbackMinStockLevelBase, ratio),
        supplier: p.replenishment.preferredSupplierId ?? '', maximum: planningQuantityInput(p.replenishment.maxStockLevelBase, ratio) })
    }).catch(err => { if (!controller.signal.aborted) setError(describeError(err, 'Không tải được cấu hình.')) })
    return () => controller.abort()
  }, [id])
  useEffect(() => {
    const controller = new AbortController()
    async function loadSuppliers() {
      try {
        const items: Supplier[] = []
        for (let page = 1; !controller.signal.aborted; page++) {
          const result = await suppliersApi.list({ isActive: true, page, pageSize: 100 }, controller.signal)
          items.push(...result.items)
          if (page >= result.totalPages) break
        }
        if (!controller.signal.aborted) {
          setSuppliers(items)
          setSupplierStatus('loaded')
        }
      } catch {
        if (!controller.signal.aborted) setSupplierStatus('failed')
      }
    }
    void loadSuppliers()
    return () => controller.abort()
  }, [])
  const display = product ? stockDisplayUnit(product) : { unitCode: '', conversionToBase: 1 }
  const quantityUnit = unitLabel(display.unitCode) || 'đơn vị'
  const ratio = display.conversionToBase
  const baseValue = (value: string, original: number | null | undefined): number | null => {
    // Keep exact historical values even for ratios such as 3 whose decimal expansion repeats.
    if (value === planningQuantityInput(original, ratio)) return original ?? null
    return planningQuantityToBase(value, ratio)
  }
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!product || busy) return
    const integer = (value: string) => value.trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0
    if (!integer(values.lead) || Number(values.lead) > 365
      || (method === 'DEMAND_BASED' && (!integer(values.coverage) || Number(values.coverage) < 1 || Number(values.coverage) > 90))) {
      setError('Thời gian chờ nhập phải từ 0 đến 365 ngày; dự trữ thêm phải từ 1 đến 90 ngày.')
      return
    }
    const minimum = baseValue(values.minimum, product.minStockLevelBase)
    const target = baseValue(values.target, product.replenishment.targetStockLevelBase)
    const safety = baseValue(values.safety, product.replenishment.safetyStockBase)
    const fallback = baseValue(values.fallbackMinimum, product.replenishment.fallbackMinStockLevelBase)
    const maximum = baseValue(values.maximum, product.replenishment.maxStockLevelBase)
    const quantities: [string, number | null][] = [[values.maximum, maximum]]
    if (method === 'MIN_MAX') quantities.push([values.minimum, minimum], [values.target, target])
    else quantities.push([values.safety, safety], [values.fallbackMinimum, fallback])
    if (quantities.some(([text, quantity]) => text.trim() !== '' && quantity === null)
      || (method === 'DEMAND_BASED' && safety === null)) {
      setError(`Số lượng theo ${quantityUnit} phải không âm và quy đổi được thành số nguyên ${unitLabel(product.baseUnit) || quantityUnit}.`)
      return
    }
    setBusy(true); setError(null)
    try {
      await replenishmentApi.configure(id, { storeSku: product.storeSku,
        minStockLevelBase: method === 'MIN_MAX' ? minimum : product.minStockLevelBase,
        replenishment: {
          enabled: values.enabled, method, leadTimeDays: Number(values.lead),
          targetStockLevelBase: method === 'MIN_MAX' ? target : product.replenishment.targetStockLevelBase,
          safetyStockBase: method === 'DEMAND_BASED' ? safety! : product.replenishment.safetyStockBase,
          targetCoverageDays: method === 'DEMAND_BASED' ? Number(values.coverage) : product.replenishment.targetCoverageDays,
          preferredSupplierId: values.supplier || null,
          ...(maximum !== (product.replenishment.maxStockLevelBase ?? null)
            ? { maxStockLevelBase: maximum, updateMaxStockLevel: true } : {}),
          fallbackMinStockLevelBase: method === 'DEMAND_BASED' ? fallback
            : product.replenishment.fallbackMinStockLevelBase ?? null,
        } })
      showToast('Đã lưu cấu hình nhập hàng.', 'success'); onSaved()
    } catch (err) { setError(err instanceof ApiError ? describeError(err, 'Không lưu được cấu hình.') : 'Không lưu được cấu hình.') }
    finally { setBusy(false) }
  }
  const methodFields: ReadonlyArray<readonly ['minimum' | 'target' | 'safety' | 'coverage', string, number, number | undefined, boolean]> = [
    ...(method === 'MIN_MAX'
      ? [['minimum', 'Tồn tối thiểu', 0, undefined, false], ['target', 'Tồn kho mục tiêu', 0, undefined, false]] as const
      : [['safety', 'Tồn an toàn', 0, undefined, true], ['coverage', 'Dự trữ thêm (ngày)', 1, 90, true]] as const),
  ]
  return <DetailModal open onClose={onClose} busy={busy}><ModalLayout header={<h3 className="text-lg font-semibold">Cấu hình nhập hàng{product ? ` · ${product.name}` : ''}</h3>}>
    {!product ? <p role={error ? 'alert' : 'status'}>{error ?? 'Đang tải cấu hình...'}</p> : <form onSubmit={save} className="space-y-4">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <fieldset disabled={busy} className="space-y-3">
        <legend className="text-sm font-semibold">Phương pháp nhập hàng</legend>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="planning-method" checked={method === 'MIN_MAX'} onChange={() => setMethod('MIN_MAX')} />Theo mức tồn kho cố định</label>
        <label className="flex items-center gap-2 text-sm"><input type="radio" name="planning-method" checked={method === 'DEMAND_BASED'} onChange={() => setMethod('DEMAND_BASED')} />Theo tốc độ bán hàng</label>
      </fieldset>
      <p className="text-sm text-slate-500">{method === 'MIN_MAX'
        ? 'Khi tồn có thể bán thấp hơn mức tối thiểu, đề xuất nhập đến mức mục tiêu. Nếu để trống mục tiêu, hệ thống dùng mức tối thiểu.'
        : 'Hệ thống dùng tốc độ bán khi có ít nhất 14 ngày theo dõi và 3 ngày có xuất bán.'}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{methodFields.map(([key, label, min, max, required]) => <label key={key} className="space-y-1 text-sm font-medium block">{label}
        <div className="relative"><input className={`${input} pr-16`} type="number" min={min} max={max} step={key === 'coverage' ? 1 : 'any'} value={values[key]} required={required} disabled={busy}
          onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-slate-500">{key === 'coverage' ? 'ngày' : quantityUnit}</span></div></label>)}
        {method === 'DEMAND_BASED' && <label className="block space-y-1 text-sm font-medium sm:col-span-2">
          Tồn tối thiểu dự phòng khi thiếu lịch sử bán
          <div className="relative"><input className={`${input} pr-16`} type="number" min={0} step="any" value={values.fallbackMinimum} disabled={busy}
            placeholder="Không bắt buộc" aria-describedby="fallback-minimum-hint"
            onChange={e => setValues(v => ({ ...v, fallbackMinimum: e.target.value }))} />
            <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-slate-500">{quantityUnit}</span></div>
          <span id="fallback-minimum-hint" className="block text-xs font-normal text-slate-500">
            Khi chưa đủ dữ liệu bán, hệ thống đề xuất nhập bù đến mức này nếu tồn có thể bán thấp hơn.
          </span>
        </label>}
      </div>
      <label className="block space-y-1 text-sm font-medium">Ngưỡng cảnh báo tồn tối đa
        <div className="relative"><input className={`${input} pr-16`} type="number" min={0} step="any" value={values.maximum} disabled={busy}
          onChange={e => setValues(v => ({ ...v, maximum: e.target.value }))} />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-slate-500">{quantityUnit}</span></div>
      </label>
      <label className="block space-y-1 text-sm font-medium">Thời gian chờ nhập (ngày)
        <div className="relative"><input className={`${input} pr-16`} type="number" min={0} max={365} step={1} required value={values.lead} disabled={busy}
          onChange={e => setValues(v => ({ ...v, lead: e.target.value }))} />
          <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-slate-500">ngày</span></div>
      </label>
      <label className="block space-y-1 border-t border-outline-variant pt-3 text-sm font-medium">Nhà cung cấp ưu tiên
        <Select className={input} value={values.supplier} disabled={busy || supplierStatus !== 'loaded'}
          onChange={e => setValues(v => ({ ...v, supplier: e.target.value }))}>
          <option value="">{supplierStatus === 'loading' ? 'Đang tải…' : supplierStatus === 'failed' ? 'Không tải được nhà cung cấp' : 'Không chọn'}</option>
          {values.supplier && !suppliers.some(s => s.id === values.supplier) && <option value={values.supplier}>
            {supplierStatus === 'loaded' ? 'Nhà cung cấp đã ngừng hoạt động' : 'Nhà cung cấp đã lưu'}
          </option>}
          {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </label>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={values.enabled} disabled={busy} onChange={e => setValues(v => ({ ...v, enabled: e.target.checked }))} />Đưa vào kế hoạch nhập hàng</label>
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 border rounded-lg">Hủy</button>
        <button disabled={busy} className="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-50">{busy ? 'Đang lưu...' : 'Lưu cấu hình'}</button></div>
    </form>}
  </ModalLayout></DetailModal>
}
