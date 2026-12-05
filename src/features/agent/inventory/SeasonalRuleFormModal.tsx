import { useState } from 'react'
import { replenishmentApi, type SeasonalRule } from '@/api/replenishmentApi'
import type { SeasonalRuleDraft } from '@/api/seasonalSuggestionsApi'
import { describeError } from '@/api/client'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ProductPicker, { type PickedProduct } from './ProductPicker'
import { todayInput, formatDate } from '@/utils/units'
import DateInput from '@/components/ui/DateInput'
import { CalendarClock } from 'lucide-react'
import SeasonalRuleProductRow, { type SeasonalRuleLine } from './SeasonalRuleProductRow'

const input = 'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm focus:ring-1 focus:ring-emerald-500'
function DraftNote({ draft }: { draft: SeasonalRuleDraft }) {
  return <div role="note" aria-label="Căn cứ của bản nháp" className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-slate-700">
    <p>Điền sẵn từ gợi ý nhập hàng vụ {draft.cropName}. Hệ thống không tự lưu: kiểm tra, sửa nếu cần rồi bấm <strong>Lưu quy tắc</strong>.</p>
    {draft.skipped.length > 0 && <p className="text-amber-800">Chưa đưa vào quy tắc vì cửa hàng chưa kinh doanh: {draft.skipped.map(s => s.productName).join(', ')}. Thêm sản phẩm vào cửa hàng trước nếu muốn nhập.</p>}
  </div>
}

/**
 * Create or edit a seasonal rule. `draft` fills a new rule in from a seasonal suggestion; the owner still saves it.
 */
export default function SeasonalRuleFormModal({ rule, draft = null, onClose, onSaved }: { rule: SeasonalRule | null; draft?: SeasonalRuleDraft | null; onClose: () => void; onSaved: () => void }) {
  const source = rule ? null : draft
  const [name, setName] = useState(rule?.name ?? source?.name ?? '')
  const [crop, setCrop] = useState(rule?.cropType ?? source?.cropType ?? 'RICE')
  const [region, setRegion] = useState(rule?.region ?? source?.region ?? '')
  const [starts, setStarts] = useState(rule?.startsOn ?? source?.startsOn ?? todayInput())
  const [ends, setEnds] = useState(rule?.endsOn ?? source?.endsOn ?? todayInput())
  const [prepare, setPrepare] = useState(String(rule?.prepareDays ?? source?.prepareDays ?? 14))
  const [active, setActive] = useState(rule?.isActive ?? true)
  const [lines, setLines] = useState<SeasonalRuleLine[]>(
    rule?.items.map(i => ({ product: i, target: i.targetStockLevelBase?.toString() ?? '', priority: i.priority ?? 'MEDIUM' }))
    ?? source?.items.map(i => ({ product: i, target: i.targetStockLevelBase?.toString() ?? '', priority: 'MEDIUM' }))
    ?? [])
  const [picked, setPicked] = useState<PickedProduct | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const save = async (event: React.FormEvent) => {
    event.preventDefault()
    if (busy) return
    if (!name.trim() || !crop.trim() || !starts || !ends || ends < starts) { setError('Nhập tên, cây trồng và khoảng ngày hợp lệ.'); return }
    if (!Number.isInteger(Number(prepare)) || Number(prepare) < 0 || Number(prepare) > 90) { setError('Số ngày chuẩn bị phải từ 0 đến 90.'); return }
    if (lines.length === 0 || lines.some(l => l.target !== '' && (!Number.isSafeInteger(Number(l.target)) || Number(l.target) < 0))) {
      setError('Thêm ít nhất một sản phẩm; mục tiêu phải không âm và quy đổi thành số nguyên đơn vị gốc, hoặc để trống.'); return
    }
    setBusy(true); setError(null)
    try {
      await replenishmentApi.saveRule(rule?.id ?? null, { name: name.trim(), cropType: crop.trim(), region: region.trim() || null,
        startsOn: starts, endsOn: ends, prepareDays: Number(prepare), isActive: active,
        version: rule?.version, items: lines.map(l => ({ storeProductId: l.product.storeProductId,
          targetStockLevelBase: l.target === '' ? null : Number(l.target), priority: l.priority })) })
      onSaved()
    } catch (err) { setError(describeError(err, 'Không lưu được quy tắc. Nếu dữ liệu đã thay đổi, đóng và mở lại để tải bản mới.')) }
    finally { setBusy(false) }
  }
  const preparationTime = Date.parse(`${starts}T00:00:00Z`) - Number(prepare) * 86_400_000
  const preparationDate = starts && prepare.trim() !== '' && Number.isInteger(Number(prepare)) && Number(prepare) >= 0 && Number(prepare) <= 90 && Number.isFinite(preparationTime)
    ? new Date(preparationTime).toISOString().slice(0, 10) : null
  const title = rule ? 'Sửa quy tắc mùa vụ' : source ? 'Tạo quy tắc mùa vụ từ gợi ý' : 'Thêm quy tắc mùa vụ'
  return <DetailModal open onClose={onClose} busy={busy} widthClassName="max-w-4xl"><ModalLayout header={<h3 className="text-lg font-semibold">{title}</h3>}>
    <form onSubmit={save} className="min-w-0 space-y-5">
      <fieldset disabled={busy} className="min-w-0 space-y-5">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {source && <DraftNote draft={source} />}
      <label className="block text-sm font-medium space-y-1">Tên quy tắc<input className={input} maxLength={150} required value={name} onChange={e => setName(e.target.value)} /></label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="text-sm font-medium space-y-1">Cây trồng<input className={input} maxLength={50} required value={crop === 'RICE' ? 'Lúa' : crop} onChange={e => setCrop(e.target.value)} /></label>
        <label className="text-sm font-medium space-y-1">Khu vực áp dụng<input className={input} maxLength={150} value={region} onChange={e => setRegion(e.target.value)} /></label>
        <label className="text-sm font-medium space-y-1">Ngày bắt đầu mùa vụ<DateInput className={input} required value={starts} onChange={e => setStarts(e.target.value)} /></label>
        <label className="text-sm font-medium space-y-1">Ngày kết thúc mùa vụ<DateInput className={input} required min={starts} value={ends} onChange={e => setEnds(e.target.value)} /></label>
        <label className="block text-sm font-medium space-y-1 sm:col-span-2">Số ngày chuẩn bị trước mùa vụ<div className="flex items-center gap-2"><input className={input} type="number" min={0} max={90} step={1} required value={prepare} onChange={e => setPrepare(e.target.value)} /><span className="shrink-0 whitespace-nowrap text-sm font-normal text-slate-500">ngày</span></div></label>
      </div>
      {preparationDate && <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-600"><CalendarClock size={16} aria-hidden="true" />Bắt đầu chuẩn bị từ {formatDate(preparationDate)}</p>}
      <section aria-label="Sản phẩm ưu tiên nhập hàng" className="space-y-3 rounded-lg border border-outline-variant p-3">
      <h4 className="text-sm font-semibold">Sản phẩm ưu tiên nhập hàng</h4>
      <div className="flex gap-2 items-start"><div className="flex-1"><ProductPicker value={picked} onChange={setPicked} /></div><button type="button" disabled={!picked || lines.length >= 100} className="h-10 px-3 rounded-lg border text-sm disabled:opacity-50" onClick={() => {
        if (!picked) return
        if (lines.some(l => l.product.storeProductId === picked.storeProductId)) { setError('Sản phẩm đã có trong quy tắc.'); return }
        setLines(current => [...current, { product: picked, target: '', priority: 'MEDIUM' }]); setPicked(null); setError(null)
      }}>Thêm sản phẩm</button></div>
      {lines.length > 0 && <div className="max-h-80 overflow-auto">
        <table className="w-full min-w-[56rem] text-left text-sm">
          <thead className="sticky top-0 bg-surface-container-low"><tr>
            <th scope="col" className="p-3">Sản phẩm</th>
            <th scope="col" className="w-24 p-3">Ưu tiên</th>
            <th scope="col" className="w-28 p-3">Mục tiêu thường</th>
            <th scope="col" className="w-60 p-3">Tồn mục tiêu mùa vụ</th>
            <th scope="col" className="p-3">Thao tác</th>
          </tr></thead>
          <tbody className="divide-y divide-outline-variant">{lines.map((line, index) => <SeasonalRuleProductRow key={line.product.storeProductId} line={line}
            onChange={updated => setLines(current => current.map((item, i) => i === index ? updated : item))}
            onRemove={() => setLines(current => current.filter((_, i) => i !== index))} />)}</tbody>
        </table>
      </div>}
      <p className="text-xs text-slate-500">Để trống tồn mục tiêu để dùng mức nhập hàng thông thường của sản phẩm.</p>
      </section>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} />Đang áp dụng</label>
      </fieldset>
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 border rounded-lg">Hủy</button><button disabled={busy} className="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-50">{busy ? 'Đang lưu...' : 'Lưu quy tắc'}</button></div>
    </form>
  </ModalLayout></DetailModal>
}
