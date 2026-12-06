import { useEffect, useState } from 'react'
import { ApiError, describeError } from '@/api/client'
import { replenishmentApi, type ReplenishmentMethod, type ReplenishmentPreview, type StorePlanningProduct } from '@/api/replenishmentApi'
import { suppliersApi, type Supplier } from '@/api/suppliersApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Select from '@/components/ui/Select'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { displayPackagingUnit } from '@/utils/packagingHierarchy'
import { useToast } from '@/context/ToastContext'
import { unitLabel } from '@/utils/units'
import { stockDisplayUnit } from './stockDisplay'
import { planningQuantityInput, planningQuantityToBase } from './planningQuantity'
import DemandPlanningPreview from './DemandPlanningPreview'

const input = 'w-full h-10 rounded-lg border border-slate-200 px-3 text-sm focus:ring-1 focus:ring-emerald-500'
export default function PlanningSettingsModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { showToast } = useToast()
  const [product, setProduct] = useState<StorePlanningProduct | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [automaticSafety, setAutomaticSafety] = useState(false)
  const [computed, setComputed] = useState<{ requestKey: string; data: ReplenishmentPreview } | null>(null)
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
      setAutomaticSafety(p.replenishment.autoSafetyStock ?? false)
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
  const quantityUnit = displayPackagingUnit(display) || 'đơn vị'
  const ratio = display.conversionToBase
  const baseValue = (value: string, original: number | null | undefined): number | null => {
    // Keep exact historical values even for ratios such as 3 whose decimal expansion repeats.
    if (value === planningQuantityInput(original, ratio)) return original ?? null
    return planningQuantityToBase(value, ratio)
  }
  const previewSafety = automaticSafety ? 0 : baseValue(values.safety, product?.replenishment.safetyStockBase)
  const previewFallback = product ? baseValue(values.fallbackMinimum, product.replenishment.fallbackMinStockLevelBase) : null
  const previewValid = values.lead.trim() !== '' && Number.isInteger(Number(values.lead)) && Number(values.lead) >= 0 && Number(values.lead) <= 365
    && values.coverage.trim() !== '' && Number.isInteger(Number(values.coverage)) && Number(values.coverage) >= 1 && Number(values.coverage) <= 90
    && previewSafety !== null && (values.fallbackMinimum.trim() === '' || previewFallback !== null)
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
    const safety = automaticSafety ? product.replenishment.safetyStockBase : baseValue(values.safety, product.replenishment.safetyStockBase)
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
          autoSafetyStock: method === 'DEMAND_BASED' ? automaticSafety : product.replenishment.autoSafetyStock,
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
  const previewRequest = previewValid ? { leadTimeDays: Number(values.lead), safetyStockBase: previewSafety!, targetCoverageDays: Number(values.coverage), fallbackMinStockLevelBase: previewFallback, autoSafetyStock: automaticSafety } : null
  const computedSafety = computed?.requestKey === JSON.stringify(previewRequest) ? computed.data.effectiveSafetyStockBase : null
  const quantityField = (key: 'minimum' | 'target' | 'fallbackMinimum' | 'maximum', label: string, placeholder?: string) => <label className="block space-y-1 text-sm font-medium">{label}
    <div className="relative"><input className={`${input} pr-20`} type="number" min={0} step="any" value={values[key]} placeholder={placeholder}
      onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} />
      <span aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-normal text-slate-500">{quantityUnit}</span></div>
  </label>
  const dayField = (key: 'lead' | 'coverage', label: string, min: number, max: number) => <label className="block space-y-1 text-sm font-medium">{label}
    <div className="flex items-center gap-2"><input className={`${input} min-w-0`} type="number" min={min} max={max} step={1} required value={values[key]}
      onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} /><span className="shrink-0 text-sm font-normal text-slate-500">ngày</span></div>
  </label>
  return <DetailModal open onClose={onClose} busy={busy} widthClassName="max-w-3xl"><ModalLayout header={<div className="space-y-3">
    <h3 className="text-lg font-semibold">Cấu hình nhập hàng</h3>
    {product && <><p className="text-sm font-semibold">{product.name}</p><PackagingDescription packaging={product.displayPackaging} baseUnit={product.baseUnit} /></>}
  </div>} footer={product && <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 border rounded-lg">Hủy</button>
    <button type="submit" form="planning-settings-form" disabled={busy} className="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-50">{busy ? 'Đang lưu...' : 'Lưu cấu hình'}</button></div>}>
    {!product ? <p role={error ? 'alert' : 'status'}>{error ?? 'Đang tải cấu hình...'}</p> : <form id="planning-settings-form" onSubmit={save} className="min-w-0 space-y-5">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <fieldset className="min-w-0 space-y-3">
          <legend className="mb-3 text-sm font-semibold">Phương pháp nhập hàng</legend>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="planning-method" checked={method === 'MIN_MAX'} onChange={() => setMethod('MIN_MAX')} />Theo mức tồn kho cố định</label>
          <label className="flex items-center gap-2 text-sm"><input type="radio" name="planning-method" checked={method === 'DEMAND_BASED'} onChange={() => setMethod('DEMAND_BASED')} />Theo tốc độ bán hàng</label>
        </fieldset>
        <p className="text-sm text-slate-500">{method === 'MIN_MAX'
          ? 'Khi tồn có thể bán thấp hơn mức tối thiểu, đề xuất nhập đến mức mục tiêu. Nếu để trống mục tiêu, hệ thống dùng mức tối thiểu.'
          : 'Hệ thống tự động phân tích lịch sử bán hàng để xác định nhu cầu nhập bổ sung.'}</p>
        <label className="block space-y-2 text-sm font-medium">Nhà cung cấp ưu tiên
          <Select className={input} value={values.supplier} disabled={busy || supplierStatus !== 'loaded'}
            onChange={e => setValues(v => ({ ...v, supplier: e.target.value }))}>
            <option value="">{supplierStatus === 'loading' ? 'Đang tải…' : supplierStatus === 'failed' ? 'Không tải được nhà cung cấp' : 'Không chọn'}</option>
            {values.supplier && !suppliers.some(s => s.id === values.supplier) && <option value={values.supplier}>Nhà cung cấp đã ngừng hoạt động</option>}
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {dayField('lead', 'Thời gian chờ nhập', 0, 365)}
          {method === 'DEMAND_BASED' && dayField('coverage', 'Số ngày dự trữ thêm', 1, 90)}
        </div>
        {method === 'MIN_MAX' ? <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">{quantityField('minimum', 'Tồn tối thiểu')}{quantityField('target', 'Tồn kho mục tiêu')}</div>
          {quantityField('maximum', 'Ngưỡng cảnh báo tồn tối đa', 'Không bắt buộc')}
        </div> : <>
          <details open className="border-t border-outline-variant pt-4">
            <summary className="cursor-pointer text-sm font-semibold">Cấu hình nâng cao</summary>
            <div className="mt-4 space-y-4">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={automaticSafety} onChange={e => setAutomaticSafety(e.target.checked)} />Tự động tính tồn an toàn</label>
              <label className="block space-y-1 text-sm font-medium">Tồn an toàn ({quantityUnit})
                <input className={input} type="number" min={0} step="any" required={!automaticSafety} disabled={automaticSafety}
                  placeholder={automaticSafety ? 'Tính từ lịch sử bán hàng' : undefined}
                  value={automaticSafety ? planningQuantityInput(computedSafety, ratio) : values.safety}
                  onChange={e => setValues(v => ({ ...v, safety: e.target.value }))} />
              </label>
              {automaticSafety && <p className="text-xs text-slate-500">Tốc độ bán trung bình × thời gian chờ nhập, hiển thị theo {quantityUnit}. Tự cập nhật theo lịch sử bán hàng.</p>}
              {quantityField('fallbackMinimum', 'Tồn dự phòng khi thiếu lịch sử bán', 'Không bắt buộc')}
              {quantityField('maximum', 'Ngưỡng cảnh báo tồn tối đa', 'Không bắt buộc')}
            </div>
          </details>
          <DemandPlanningPreview id={id} packaging={display} enabled={values.enabled} request={previewRequest} onResult={setComputed} />
        </>}
        <label className="flex items-center gap-2 border-t border-outline-variant pt-4 text-sm"><input type="checkbox" checked={values.enabled} onChange={e => setValues(v => ({ ...v, enabled: e.target.checked }))} />Bật đề xuất nhập hàng</label>
      </fieldset>
    </form>}
  </ModalLayout></DetailModal>
}
