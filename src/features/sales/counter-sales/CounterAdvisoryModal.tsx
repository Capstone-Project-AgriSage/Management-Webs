import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowLeft } from 'lucide-react'
import Modal from '@/components/ui/Modal'
import FilterSelect from '@/components/ui/FilterSelect'
import SearchInput from '@/components/ui/SearchInput'
import ServerPagination from '@/components/ui/ServerPagination'
import ProductThumb from '@/components/ui/ProductThumb'
import { useToast } from '@/context/ToastContext'
import { describeError } from '@/api/client'
import { counterSalesApi, type CounterSaleProductResponse } from '@/api/counterSalesApi'
import { counterAdvisoryApi, MAX_AREA_SQM, type AdvisedProduct, type AdvisoryProblem, type CounterAdvice, type GrowthStage } from '@/api/advisoryApi'
import type { CatalogPackaging, Paged } from '@/api/types'
import { packagingLabel } from '@/utils/packaging'
import { formatVnd } from '@/utils/money'
import { CROP_CODES, GROUP_LABEL, GROWTH_STAGE_LABEL, GROWTH_STAGES, PROBLEM_TYPE_LABEL, TREATMENT_KIND_LABEL, cropLabel, diseaseLabel } from '@/features/diagnosis/diagnosisLabels'
import PackagingStockOptions from './PackagingStockOptions'
import type { CartItem, DraftCustomer } from './orderDraft'

const PROBLEM_PAGE_SIZE = 6
const AREA_UNITS = [{ value: 'm2', label: 'm²', sqm: 1 }, { value: 'ha', label: 'ha', sqm: 10_000 }]
const AREA_ERROR = `Diện tích phải lớn hơn 0 và tối đa ${(MAX_AREA_SQM / 10_000).toLocaleString('vi-VN')} ha.`
const EMPTY_REASON: Record<string, string> = {
  NO_APPROVED_PRODUCT: 'Chưa có sản phẩm nào được duyệt cho vấn đề này.',
  NO_PRODUCT_FOR_STAGE: 'Chưa có sản phẩm hợp với giai đoạn đã chọn. Thử giai đoạn khác hoặc chọn "Chưa rõ".',
  NOTHING_IN_STORE: 'Các sản phẩm phù hợp hiện chưa bán hoặc chưa có giá.',
}
const STOCK: Record<AdvisedProduct['stockStatus'], { label: string; className: string }> = {
  ENOUGH: { label: 'Đủ hàng', className: 'bg-emerald-100 text-emerald-800' },
  NOT_ENOUGH: { label: 'Không đủ số lượng', className: 'bg-amber-100 text-amber-800' },
  OUT_OF_STOCK: { label: 'Hết hàng', className: 'bg-rose-100 text-rose-700' },
}

/** Empty is valid: the products are shown without a quantity. */
function parseArea(text: string, unit: string): number | undefined | null {
  const trimmed = text.trim().replace(',', '.')
  if (!trimmed) return undefined
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null
  const sqm = Math.round(Number(trimmed) * AREA_UNITS.find(u => u.value === unit)!.sqm * 10) / 10
  return sqm > 0 && sqm <= MAX_AREA_SQM ? sqm : null
}

interface Props {
  customer: DraftCustomer
  onClose: () => void
  onAddToCart: (item: CartItem) => void
}

/**
 * Advice for the customer at the counter (ADVISORY.md section 7b): the problem, the field, then the products with the
 * quantity to buy, added to the order being put together. The server decides products, quantities and prices.
 */
export default function CounterAdvisoryModal({ customer, onClose, onAddToCart }: Props) {
  const { showToast } = useToast()
  const registered = customer.kind === 'REGISTERED' ? customer.customer : null
  const [search, setSearch] = useState('')
  const [crop, setCrop] = useState('')
  const [page, setPage] = useState(1)
  const [problems, setProblems] = useState<Paged<AdvisoryProblem> | null>(null)
  const [problemError, setProblemError] = useState('')
  const [retry, setRetry] = useState(0)
  const [problem, setProblem] = useState<AdvisoryProblem | null>(null)
  const [areaText, setAreaText] = useState('')
  const [unit, setUnit] = useState('ha')
  const [stage, setStage] = useState<GrowthStage | ''>('')
  const [areaError, setAreaError] = useState('')
  const [advice, setAdvice] = useState<CounterAdvice | null>(null)
  const [adviceError, setAdviceError] = useState('')
  const [loading, setLoading] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [adding, setAdding] = useState<string | null>(null)
  const [choosing, setChoosing] = useState<CounterSaleProductResponse | null>(null)
  const request = useRef<AbortController | null>(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; request.current?.abort() } }, [])

  useEffect(() => {
    const controller = new AbortController()
    setProblemError('')
    const timer = setTimeout(() => {
      counterAdvisoryApi.problems({ search: search.trim() || undefined, cropType: crop || undefined, page, pageSize: PROBLEM_PAGE_SIZE }, controller.signal)
        .then(setProblems)
        .catch(e => { if (!controller.signal.aborted) { setProblems(null); setProblemError(describeError(e, 'Không tải được danh sách vấn đề.')) } })
    }, 300)
    return () => { clearTimeout(timer); controller.abort() }
  }, [search, crop, page, retry])

  function advise(target: AdvisoryProblem) {
    const areaSqm = parseArea(areaText, unit)
    if (areaSqm === null) { setAreaError(AREA_ERROR); return }
    setAreaError(''); setAdviceError(''); setAdvice(null); setAdded([]); setChoosing(null); setLoading(true)
    request.current?.abort()
    const controller = request.current = new AbortController()
    counterAdvisoryApi.recommend({
      diseaseId: target.id,
      areaSqm,
      growthStage: target.cropType === 'RICE' && stage ? stage : undefined,
      farmerProfileId: registered?.id,
      queryText: search.trim().slice(0, 200) || undefined,
    }, controller.signal)
      .then(result => { if (!controller.signal.aborted) { setAdvice(result); setLoading(false) } })
      .catch(e => { if (!controller.signal.aborted) { setAdviceError(describeError(e, 'Không lấy được gợi ý.')); setLoading(false) } })
  }
  function back() {
    request.current?.abort()
    setProblem(null); setAdvice(null); setAdviceError(''); setLoading(false); setChoosing(null); setStage('')
  }

  async function add(item: AdvisedProduct) {
    if (adding) return
    setAdding(item.storeProductId)
    try {
      const response = await counterSalesApi.getProduct(item.storeProductId)
      if (!alive.current) return
      if (!item.plan) { setChoosing(response); return }
      const lines = item.plan.lines.map(line => ({ line, pack: response.product.packagings.find(p => p.id === line.productPackagingId) }))
      if (lines.some(l => !l.pack)) { showToast('Quy cách vừa thay đổi. Tính lại số lượng rồi thêm vào đơn.', 'warning'); return }
      for (const { line, pack } of lines) addPack(response, pack!, line.quantity)
      setAdded(prev => [...prev, item.storeProductId])
      showToast(`Đã thêm ${item.name} vào đơn`, 'success')
    } catch (e) {
      if (alive.current) showToast(describeError(e, 'Không tải được quy cách của sản phẩm.'), 'error')
    } finally {
      if (alive.current) setAdding(null)
    }
  }
  function addPack(response: CounterSaleProductResponse, pack: CatalogPackaging, quantity: number) {
    onAddToCart({ product: response.product, packagingId: pack.id, packagingName: packagingLabel(pack), conversionToBase: pack.conversionToBase, quantity, price: pack.price ?? 0 })
  }

  const products = advice ? [...advice.protection, ...advice.nutrition] : []
  return <Modal open onClose={onClose} title="Tư vấn vật tư" widthClassName="max-w-4xl"
    description={registered ? `Giá và lịch sử tư vấn theo khách ${registered.fullName}.` : 'Khách lẻ: tính theo giá bán lẻ và không lưu lịch sử tư vấn.'}>
    {!problem ? <>
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <SearchInput value={search} onChange={value => { setSearch(value); setPage(1) }} placeholder="Tìm bệnh, sâu hại, triệu chứng..." label="Tìm vấn đề" />
        <FilterSelect label="Cây trồng" value={crop} onChange={value => { setCrop(value); setPage(1) }}
          options={[{ value: '', label: 'Mọi cây trồng' }, ...CROP_CODES.map(value => ({ value, label: cropLabel(value) }))]} />
      </div>
      {problemError ? <p role="alert" className="py-6 text-center text-sm">{problemError} <button type="button" className="font-semibold text-primary" onClick={() => setRetry(n => n + 1)}>Thử lại</button></p>
        : !problems ? <p role="status" className="py-6 text-center text-sm text-slate-500">Đang tải…</p>
        : !problems.items.length ? <p className="py-6 text-center text-sm text-slate-500">Không tìm thấy vấn đề phù hợp. Thử từ khóa khác.</p>
        : <ul className="grid gap-3 sm:grid-cols-2" aria-label="Danh sách vấn đề">
          {problems.items.map(p => <li key={p.id}>
            <button type="button" onClick={() => { setProblem(p); advise(p) }} className="h-full w-full rounded-lg border border-slate-200 p-3 text-left hover:border-primary hover:bg-primary/5">
              <span className="block font-semibold text-slate-900">{diseaseLabel(p.code, p.name)}</span>
              <span className="block text-xs text-slate-500">{cropLabel(p.cropType)} · {PROBLEM_TYPE_LABEL[p.problemType] ?? p.problemType}</span>
              {p.summary && <span className="mt-1 block text-sm text-slate-600 line-clamp-2">{p.summary}</span>}
            </button>
          </li>)}
        </ul>}
      {problems && problems.totalPages > 1 && <ServerPagination page={page} pageSize={PROBLEM_PAGE_SIZE} totalCount={problems.totalCount} totalPages={problems.totalPages} unitLabel="vấn đề" onPageChange={setPage} />}
    </> : <>
      <button type="button" onClick={back} className="inline-flex min-h-10 items-center gap-2 text-sm font-semibold text-primary"><ArrowLeft size={16} aria-hidden="true" /> Chọn vấn đề khác</button>
      <div>
        <h3 className="text-lg font-bold text-slate-900">{diseaseLabel(problem.code, problem.name)}</h3>
        <p className="text-xs text-slate-500">{cropLabel(problem.cropType)} · {PROBLEM_TYPE_LABEL[problem.problemType] ?? problem.problemType}</p>
        {(advice?.problem.symptoms ?? problem.summary) && <p className="mt-1 text-sm text-slate-600">{advice?.problem.symptoms ?? problem.summary}</p>}
      </div>
      <form noValidate className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3" onSubmit={(e: FormEvent) => { e.preventDefault(); advise(problem) }}>
        <label className="text-sm font-medium">Diện tích
          <input value={areaText} onChange={e => setAreaText(e.target.value)} inputMode="decimal" maxLength={12} placeholder="Ví dụ: 1,5" aria-invalid={!!areaError}
            aria-describedby={areaError ? 'counter-advice-area-error' : undefined} className="mt-1 block min-h-[42px] w-32 rounded-lg border border-slate-300 bg-white px-3" />
        </label>
        <FilterSelect label="Đơn vị" className="w-24" value={unit} onChange={setUnit} options={AREA_UNITS} />
        {problem.cropType === 'RICE' && <FilterSelect label="Giai đoạn lúa" className="w-44" value={stage} onChange={value => setStage(value as GrowthStage | '')}
          options={[{ value: '', label: 'Chưa rõ' }, ...GROWTH_STAGES.map(value => ({ value, label: GROWTH_STAGE_LABEL[value] }))]} />}
        <button type="submit" disabled={loading} className="min-h-[42px] rounded-lg bg-primary px-4 text-sm font-bold text-on-primary disabled:opacity-50">{loading ? 'Đang tính…' : 'Tính số lượng'}</button>
        {areaError && <p id="counter-advice-area-error" role="alert" className="w-full text-sm text-rose-600">{areaError}</p>}
      </form>
      {adviceError && <p role="alert" className="text-sm text-rose-600">{adviceError}</p>}
      {advice && !products.length && <p className="py-4 text-center text-sm text-slate-600">{EMPTY_REASON[advice.emptyReason ?? ''] ?? 'Chưa có sản phẩm gợi ý.'}</p>}
      {advice && (['PROTECTION', 'NUTRITION'] as const).map(group => {
        const items = products.filter(p => p.group === group)
        return items.length > 0 && <section key={group} aria-label={GROUP_LABEL[group]} className="space-y-3">
          <h4 className="font-bold text-slate-900">{GROUP_LABEL[group]}</h4>
          {items.map(p => <article key={p.storeProductId} aria-label={p.name} className="rounded-lg border border-slate-200 p-3">
            <div className="flex gap-3">
              <ProductThumb src={p.imageUrl} alt="" className="size-16 shrink-0 rounded-lg border border-slate-200" iconSize={22} />
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                <p className="font-semibold text-slate-900">{p.name}</p>
                <p className="flex flex-wrap gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 font-medium ${STOCK[p.stockStatus].className}`}>{STOCK[p.stockStatus].label}</span>
                  {p.preHarvestDays !== null && <span className="rounded-full bg-slate-100 px-2 py-0.5">Cách ly {p.preHarvestDays} ngày</span>}</p>
                <p className="text-slate-600">{p.reason}</p>
                {p.registrationSource && <p className="text-xs text-slate-500">Đăng ký: {p.registrationSource}</p>}
                <p><strong>Liều dùng:</strong> {p.doseText}{p.applications > 1 && ` Dùng ${p.applications} lần.`}</p>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-sm">
              {p.plan ? <p>Cần mua: <strong>{p.plan.lines.map(l => `${l.quantity.toLocaleString('vi-VN')} × ${l.packagingName}`).join(' + ')}</strong> · {formatVnd(p.plan.totalAmount)}</p>
                : <p className="text-slate-500">{areaText.trim() ? 'Chưa tính được số lượng cho sản phẩm này.' : 'Nhập diện tích để biết số lượng cần mua.'}</p>}
              <button type="button" disabled={p.stockStatus === 'OUT_OF_STOCK' || adding !== null || added.includes(p.storeProductId)} onClick={() => void add(p)}
                className="min-h-10 rounded-lg border border-primary px-4 font-bold text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-50">
                {added.includes(p.storeProductId) ? 'Đã thêm vào đơn' : adding === p.storeProductId ? 'Đang thêm…' : p.plan ? 'Thêm vào đơn' : 'Chọn quy cách'}</button>
            </div>
            {choosing?.product.id === p.storeProductId && <div className="mt-3 border-t border-slate-100 pt-3">
              <PackagingStockOptions product={choosing.product} stock={choosing.stock} onSelect={pack => {
                addPack(choosing, pack, 1); setChoosing(null); setAdded(prev => [...prev, p.storeProductId])
                showToast(`Đã thêm ${p.name} · ${packagingLabel(pack)}`, 'success')
              }} /></div>}
          </article>)}
        </section>
      })}
      {advice && advice.careGuidance.length > 0 && <details className="rounded-lg border border-slate-200 p-3 text-sm">
        <summary className="cursor-pointer font-semibold">Cách chăm sóc và phòng ngừa</summary>
        <ul className="mt-2 space-y-2">{advice.careGuidance.map(c => <li key={c.id}><strong>{TREATMENT_KIND_LABEL[c.type] ?? c.type}: {c.title}.</strong> {c.instructions}{c.precautions && <span className="text-amber-700"> Lưu ý: {c.precautions}</span>}</li>)}</ul>
      </details>}
      {advice && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{advice.safetyNote}</p>}
    </>}
  </Modal>
}
