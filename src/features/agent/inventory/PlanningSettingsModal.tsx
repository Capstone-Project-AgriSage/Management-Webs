import { useEffect, useState } from 'react'
import { ApiError, describeError } from '@/api/client'
import { replenishmentApi, type ReplenishmentMethod, type StorePlanningProduct } from '@/api/replenishmentApi'
import { suppliersApi, type Supplier } from '@/api/suppliersApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Select from '@/components/ui/Select'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { displayPackagingUnit, isMeasuredUnit } from '@/utils/packagingHierarchy'
import { useToast } from '@/context/ToastContext'
import { unitLabel } from '@/utils/units'
import { stockDisplayUnit } from './stockDisplay'
import { planningQuantityInput, planningQuantityToBase } from './planningQuantity'
import DemandPlanningPreview from './DemandPlanningPreview'

const input = 'w-full h-10 rounded-lg border border-slate-200 px-3 text-sm focus:ring-1 focus:ring-emerald-500'
const settingsUnit = (product: StorePlanningProduct) => isMeasuredUnit(product.baseUnit)
  ? stockDisplayUnit(product) : { unitCode: product.baseUnit, conversionToBase: 1 }
export default function PlanningSettingsModal({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved: () => void }) {
  const { showToast } = useToast()
  const [product, setProduct] = useState<StorePlanningProduct | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [supplierStatus, setSupplierStatus] = useState<'loading' | 'loaded' | 'failed'>('loading')
  const [method, setMethod] = useState<ReplenishmentMethod>('DEMAND_BASED')
  const [values, setValues] = useState({
    minimum: '', target: '', lead: '7', coverage: '14', fallbackMinimum: '',
    supplier: '', enabled: true, maximum: '',
  })
  useEffect(() => {
    const controller = new AbortController()
    replenishmentApi.product(id, controller.signal).then(p => {
      if (controller.signal.aborted) return
      if (!p?.baseUnit?.trim() || !p.replenishment) {
        setError('Thiếu đơn vị cơ sở hoặc cấu hình nhập hàng. Vui lòng tải lại sản phẩm.')
        return
      }
      setProduct(p)
      setMethod(p.replenishment.method === 'MIN_MAX' && (p.minStockLevelBase != null || p.replenishment.targetStockLevelBase != null)
        ? 'MIN_MAX' : 'DEMAND_BASED')
      const ratio = settingsUnit(p).conversionToBase
      setValues({ minimum: planningQuantityInput(p.minStockLevelBase, ratio), target: planningQuantityInput(p.replenishment.targetStockLevelBase, ratio),
        lead: String(p.replenishment.leadTimeDays),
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
  const display = product ? settingsUnit(product) : { unitCode: '', conversionToBase: 1 }
  const quantityUnit = displayPackagingUnit(display) || 'đơn vị'
  const ratio = display.conversionToBase
  const baseValue = (value: string, original: number | null | undefined): number | null => {
    // Keep exact historical values even for ratios such as 3 whose decimal expansion repeats.
    if (value === planningQuantityInput(original, ratio)) return original ?? null
    return planningQuantityToBase(value, ratio)
  }
  const previewFallback = product ? baseValue(values.fallbackMinimum, product.replenishment.fallbackMinStockLevelBase) : null
  const previewMinimum = product ? baseValue(values.minimum, product.minStockLevelBase) : null
  const previewTarget = product ? baseValue(values.target, product.replenishment.targetStockLevelBase) : null
  const previewValid = method === 'DEMAND_BASED'
    ? values.lead.trim() !== '' && Number.isInteger(Number(values.lead)) && Number(values.lead) >= 0 && Number(values.lead) <= 365
      && values.coverage.trim() !== '' && Number.isInteger(Number(values.coverage)) && Number(values.coverage) >= 1 && Number(values.coverage) <= 90
      && (values.fallbackMinimum.trim() === '' || previewFallback !== null)
      : (values.minimum.trim() === '' || previewMinimum !== null) && (values.target.trim() === '' || previewTarget !== null)
        && (previewTarget == null || previewMinimum == null || previewTarget >= previewMinimum)
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!product || busy) return
    const integer = (value: string) => value.trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= 0
    if (method === 'DEMAND_BASED' && (!integer(values.lead) || Number(values.lead) > 365
      || !integer(values.coverage) || Number(values.coverage) < 1 || Number(values.coverage) > 90)) {
      setError('Thời gian chờ nhập phải từ 0 đến 365 ngày; dự trữ thêm phải từ 1 đến 90 ngày.')
      return
    }
    const minimum = baseValue(values.minimum, product.minStockLevelBase)
    const target = baseValue(values.target, product.replenishment.targetStockLevelBase)
    const fallback = baseValue(values.fallbackMinimum, product.replenishment.fallbackMinStockLevelBase)
    const maximum = method === 'DEMAND_BASED' ? baseValue(values.maximum, product.replenishment.maxStockLevelBase) : product.replenishment.maxStockLevelBase ?? null
    const quantities: [string, number | null][] = []
    if (method === 'MIN_MAX') quantities.push([values.minimum, minimum], [values.target, target])
    else quantities.push([values.fallbackMinimum, fallback], [values.maximum, maximum])
    if (quantities.some(([text, quantity]) => text.trim() !== '' && quantity === null)) {
      setError(`Số lượng theo ${quantityUnit} phải không âm và quy đổi được thành số nguyên ${unitLabel(product.baseUnit) || quantityUnit}.`)
      return
    }
    if (method === 'MIN_MAX' && minimum != null && target != null && target < minimum) {
      setError('Tồn mục tiêu phải lớn hơn hoặc bằng tồn tối thiểu.')
      return
    }
    setBusy(true); setError(null)
    try {
      await replenishmentApi.configure(id, { storeSku: product.storeSku,
        minStockLevelBase: method === 'MIN_MAX' ? minimum : product.minStockLevelBase,
        replenishment: {
          enabled: values.enabled, method, leadTimeDays: method === 'DEMAND_BASED' ? Number(values.lead) : product.replenishment.leadTimeDays,
          targetStockLevelBase: method === 'MIN_MAX' ? target : product.replenishment.targetStockLevelBase,
          autoSafetyStock: method === 'DEMAND_BASED' ? true : product.replenishment.autoSafetyStock,
          safetyStockBase: product.replenishment.safetyStockBase,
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
  const previewRequest = previewValid ? { leadTimeDays: method === 'DEMAND_BASED' ? Number(values.lead) : product?.replenishment.leadTimeDays ?? 7, safetyStockBase: 0,
    targetCoverageDays: method === 'DEMAND_BASED' ? Number(values.coverage) : product?.replenishment.targetCoverageDays ?? 14, fallbackMinStockLevelBase: previewFallback,
    autoSafetyStock: true, method, minStockLevelBase: previewMinimum, targetStockLevelBase: previewTarget } : null
  const quantityField = (key: 'minimum' | 'target' | 'fallbackMinimum' | 'maximum', label: string, placeholder?: string) => <label className="block space-y-1 text-sm font-medium">{label} ({quantityUnit})
    <input aria-label={label} className={input} type="number" min={0} step="any" value={values[key]} placeholder={placeholder}
      onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} />
  </label>
  const dayField = (key: 'lead' | 'coverage', label: string, min: number, max: number, hint: string) => <label className="block space-y-1 text-sm font-medium">{label}{key === 'lead' && ' (ngày)'}
    <input aria-label={label} className={input} type="number" min={min} max={max} step={1} required value={values[key]}
      onChange={e => setValues(v => ({ ...v, [key]: e.target.value }))} />
    <span className="block text-xs font-normal text-on-surface-variant">{hint}</span>
  </label>
  return <DetailModal open onClose={onClose} busy={busy} title="Cấu hình nhập hàng" panelClassName="planning-settings-panel"><ModalLayout header={<div className="space-y-2">
    <h3 className="text-lg font-semibold">Cấu hình nhập hàng</h3>
    {product && <><p className="text-sm font-semibold">{product.name}</p><PackagingDescription packaging={product.displayPackaging} baseUnit={product.baseUnit} /></>}
  </div>} footer={product && <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 border rounded-lg">Hủy</button>
    <button type="submit" form="planning-settings-form" disabled={busy} className="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-50">{busy ? 'Đang lưu...' : 'Lưu cấu hình'}</button></div>}>
    {!product ? <p role={error ? 'alert' : 'status'}>{error ?? 'Đang tải cấu hình...'}</p> : <form id="planning-settings-form" onSubmit={save} className="min-w-0 space-y-5">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-xs font-semibold text-on-surface-variant">Phương pháp nhập hàng</legend>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="planning-method" className="mt-0.5 accent-emerald-600" checked={method === 'DEMAND_BASED'} onChange={() => setMethod('DEMAND_BASED')} />
            <span><strong>Theo nhu cầu bán hàng (Tự động)</strong><span className="ml-2 text-xs text-on-surface-variant">Hệ thống phân tích lịch sử bán và tự tính lượng hàng cần nhập.</span></span></label>
          <label className="flex items-start gap-2 text-sm"><input type="radio" name="planning-method" className="mt-0.5 accent-emerald-600" checked={method === 'MIN_MAX'} onChange={() => setMethod('MIN_MAX')} />
            <span><strong>Theo mức tồn cố định (Thủ công)</strong><span className="ml-2 text-xs text-on-surface-variant">Thiết lập mức tồn tối thiểu và tồn mục tiêu.</span></span></label>
        </fieldset>
        <label className="block space-y-2 text-sm font-medium">Nhà cung cấp ưu tiên
          <Select className={input} value={values.supplier} disabled={busy || supplierStatus !== 'loaded'}
            onChange={e => setValues(v => ({ ...v, supplier: e.target.value }))}>
            <option value="">{supplierStatus === 'loading' ? 'Đang tải…' : supplierStatus === 'failed' ? 'Không tải được nhà cung cấp' : 'Không chọn'}</option>
            {values.supplier && !suppliers.some(s => s.id === values.supplier) && <option value={values.supplier}>Nhà cung cấp đã ngừng hoạt động</option>}
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </label>
        {method === 'DEMAND_BASED' ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {dayField('lead', 'Thời gian chờ nhập', 0, 365, 'Thời gian từ lúc đặt đến khi nhận hàng.')}
          {dayField('coverage', 'Số ngày dự trữ thêm', 1, 90, 'Lượng hàng muốn dự trữ bổ sung.')}
        </div> : <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {quantityField('minimum', 'Tồn tối thiểu')}{quantityField('target', 'Tồn mục tiêu')}
        </div>}
        <div className="border-t border-outline-variant pt-4">
        <DemandPlanningPreview id={id} packaging={display} enabled={values.enabled} request={previewRequest} />
        </div>
        {method === 'DEMAND_BASED' && <details className="border-t border-outline-variant pt-3">
            <summary className="cursor-pointer text-sm font-semibold">Cấu hình nâng cao</summary>
            <div className="mt-4 space-y-4">
                <p className="text-xs text-on-surface-variant">Ưu tiên mùa vụ, sau đó tính theo lịch sử bán; chỉ dùng mức tồn dự phòng khi chưa đủ dữ liệu.</p>
                {quantityField('fallbackMinimum', 'Tồn dự phòng khi thiếu lịch sử bán', 'Không bắt buộc')}
              {quantityField('maximum', 'Ngưỡng cảnh báo tồn tối đa', 'Không bắt buộc')}
              <p className="text-xs text-on-surface-variant">Tồn an toàn = tốc độ bán × thời gian chờ nhập. Tồn mục tiêu = tốc độ bán × (thời gian chờ nhập + số ngày dự trữ thêm) + tồn an toàn. Áp dụng mục tiêu mùa vụ nếu cao hơn và làm tròn lượng cần nhập theo quy cách mua.</p>
            </div>
          </details>}
        <label className="flex items-center gap-2 border-t border-outline-variant pt-4 text-sm"><input type="checkbox" checked={values.enabled} onChange={e => setValues(v => ({ ...v, enabled: e.target.checked }))} />Bật đề xuất nhập hàng</label>
      </fieldset>
    </form>}
  </ModalLayout></DetailModal>
}
