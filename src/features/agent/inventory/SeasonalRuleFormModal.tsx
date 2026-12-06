import { useEffect, useState } from 'react'
import { replenishmentApi, type SeasonalRule } from '@/api/replenishmentApi'
import type { SeasonalRuleDraft } from '@/api/seasonalSuggestionsApi'
import { describeError } from '@/api/client'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ProductPicker, { type PickedProduct } from './ProductPicker'
import { todayInput, formatDate } from '@/utils/units'
import DateInput from '@/components/ui/DateInput'
import Select from '@/components/ui/Select'
import { cropSeasonsApi, type CropSeason } from '@/api/cropSeasonsApi'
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
  const [seasons, setSeasons] = useState<CropSeason[]>([])
  const [seasonId, setSeasonId] = useState(rule?.cropSeasonId ?? '')
  const [seasonsLoading, setSeasonsLoading] = useState(true)
  const [seasonsError, setSeasonsError] = useState(false)
  const [reloadSeasons, setReloadSeasons] = useState(0)
  const selectedSeason = seasons.find(s => s.id === seasonId)
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      const first = await cropSeasonsApi.getSeasons({ pageSize: 100 })
      const rest = await Promise.all(Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => cropSeasonsApi.getSeasons({ pageSize: 100, page: i + 2 })))
      if (!cancelled) setSeasons([first, ...rest].flatMap(page => page.items))
    }
    load().catch(() => { if (!cancelled) setSeasonsError(true) }).finally(() => { if (!cancelled) setSeasonsLoading(false) })
    return () => { cancelled = true }
  }, [reloadSeasons])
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
    if (!rule && !selectedSeason) { setError('Chọn vụ mùa áp dụng trước khi lưu quy tắc.'); return }
    if (seasonId && (!selectedSeason || seasonsLoading || seasonsError)) { setError('Chưa tải được vụ mùa đã chọn. Vui lòng thử lại.'); return }
    if (!name.trim() || !(selectedSeason?.cropType ?? crop).trim() || !(selectedSeason?.startsOn ?? starts) || !(selectedSeason?.endsOn ?? ends) || (selectedSeason?.endsOn ?? ends) < (selectedSeason?.startsOn ?? starts)) { setError('Nhập tên, cây trồng và khoảng ngày hợp lệ.'); return }
    if (!Number.isInteger(Number(prepare)) || Number(prepare) < 0 || Number(prepare) > 90) { setError('Số ngày chuẩn bị phải từ 0 đến 90.'); return }
    if (lines.length === 0 || lines.some(l => l.target !== '' && (!Number.isSafeInteger(Number(l.target)) || Number(l.target) < 0))) {
      setError('Thêm ít nhất một sản phẩm; mục tiêu phải không âm và quy đổi thành số nguyên đơn vị gốc, hoặc để trống.'); return
    }
    setBusy(true); setError(null)
    try {
      await replenishmentApi.saveRule(rule?.id ?? null, { name: name.trim(), cropSeasonId: seasonId || null, cropType: selectedSeason?.cropType ?? crop.trim(), region: selectedSeason ? selectedSeason.region : region.trim() || null,
        startsOn: selectedSeason?.startsOn ?? starts, endsOn: selectedSeason?.endsOn ?? ends, prepareDays: Number(prepare), isActive: active,
        version: rule?.version, items: lines.map(l => ({ storeProductId: l.product.storeProductId,
          targetStockLevelBase: l.target === '' ? null : Number(l.target), priority: l.priority })) })
      onSaved()
    } catch (err) { setError(describeError(err, 'Không lưu được quy tắc. Nếu dữ liệu đã thay đổi, đóng và mở lại để tải bản mới.')) }
    finally { setBusy(false) }
  }
  const preparationTime = Date.parse(`${selectedSeason?.startsOn ?? starts}T00:00:00Z`) - Number(prepare) * 86_400_000
  const preparationDate = (selectedSeason?.startsOn ?? starts) && prepare.trim() !== '' && Number.isInteger(Number(prepare)) && Number(prepare) >= 0 && Number(prepare) <= 90 && Number.isFinite(preparationTime)
    ? new Date(preparationTime).toISOString().slice(0, 10) : null
  const title = rule ? 'Sửa quy tắc mùa vụ' : source ? 'Tạo quy tắc mùa vụ từ gợi ý' : 'Thêm quy tắc nhập hàng theo mùa vụ'
  return <DetailModal open onClose={onClose} busy={busy} widthClassName="max-w-3xl"><ModalLayout header={<h3 className="text-lg font-semibold">{title}</h3>}>
    <form onSubmit={save} className="min-w-0 space-y-5">
      <fieldset disabled={busy} className="min-w-0 space-y-5">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {source && <DraftNote draft={source} />}
      <label className="block text-sm font-medium space-y-1">Tên quy tắc *<input className={input} maxLength={150} required value={name} onChange={e => setName(e.target.value)} /></label>
      <label className="block space-y-1 text-sm font-medium">Vụ mùa áp dụng *
        <Select className={input} value={seasonId} disabled={seasonsLoading || seasonsError} required={!rule}
          onChange={e => { setSeasonId(e.target.value); setError(null) }}>
          <option value="">{seasonsLoading ? 'Đang tải vụ mùa…' : 'Chọn vụ mùa'}</option>
          {seasons.filter(s => s.id === seasonId || (s.status !== 'CLOSED' && (!s.seasonalRuleId || s.seasonalRuleId === rule?.id)))
            .map(s => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
        </Select>
      </label>
      {selectedSeason?.status === 'CLOSED' && <p role="status" className="text-sm text-amber-700">Vụ mùa đã đóng, không thể sửa quy tắc nhập hàng.</p>}
      {seasonsError && <p role="alert" className="text-sm text-rose-700">Không tải được danh sách vụ mùa. <button type="button" className="underline" onClick={() => { setSeasonsLoading(true); setSeasonsError(false); setReloadSeasons(n => n + 1) }}>Thử lại</button></p>}
      {!seasonsLoading && !seasonsError && !seasons.some(s => s.status !== 'CLOSED' && (!s.seasonalRuleId || s.seasonalRuleId === rule?.id)) && <p className="text-sm text-slate-600">Chưa có vụ mùa có thể áp dụng. Hãy tạo vụ mùa trước tại mục Vụ mùa.</p>}
      {selectedSeason ? <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
        <dl className="space-y-2">
          <div className="flex justify-between gap-4"><dt>Cây trồng</dt><dd className="font-medium">{selectedSeason.cropType === 'RICE' ? 'Lúa' : selectedSeason.cropType}</dd></div>
          <div className="flex justify-between gap-4"><dt>Khu vực</dt><dd>{selectedSeason.region || 'Chưa chỉ định'}</dd></div>
          <div className="flex justify-between gap-4"><dt>Thời gian mùa vụ</dt><dd>{formatDate(selectedSeason.startsOn)} – {formatDate(selectedSeason.endsOn)}</dd></div>
        </dl><p className="text-xs text-slate-500">Thông tin được lấy tự động từ vụ mùa đã chọn.</p>
      </div> : rule && !seasonId ? <div className="grid gap-4 sm:grid-cols-2">
        <p className="text-xs text-amber-700 sm:col-span-2">Quy tắc cũ chưa liên kết vụ mùa. Có thể giữ lịch hiện tại hoặc chọn vụ mùa để đồng bộ.</p>
        <label className="text-sm space-y-1">Cây trồng<input className={input} required maxLength={50} value={crop === 'RICE' ? 'Lúa' : crop} onChange={e => setCrop(e.target.value === 'Lúa' ? 'RICE' : e.target.value)} /></label>
        <label className="text-sm space-y-1">Khu vực<input className={input} maxLength={150} value={region} onChange={e => setRegion(e.target.value)} /></label>
        <label className="text-sm space-y-1">Bắt đầu mùa vụ<DateInput className={input} required value={starts} onChange={e => setStarts(e.target.value)} /></label>
        <label className="text-sm space-y-1">Kết thúc mùa vụ<DateInput className={input} required min={starts} value={ends} onChange={e => setEnds(e.target.value)} /></label>
      </div> : null}
      <label className="block text-sm font-medium space-y-1">Số ngày chuẩn bị trước mùa vụ *<div className="flex items-center gap-2"><input className={input} type="number" min={0} max={90} step={1} required value={prepare} onChange={e => setPrepare(e.target.value)} /><span className="shrink-0 text-sm font-normal text-slate-500">ngày</span></div></label>
      {preparationDate && <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-600"><CalendarClock size={16} aria-hidden="true" />Bắt đầu chuẩn bị từ {formatDate(preparationDate)}</p>}
      <section aria-label="Sản phẩm ưu tiên nhập hàng" className="space-y-3 rounded-lg border border-outline-variant p-3">
      <h4 className="text-sm font-semibold">Sản phẩm ưu tiên nhập hàng</h4>
      <div className="flex gap-2 items-start"><div className="flex-1"><ProductPicker value={picked} onChange={setPicked} /></div><button type="button" disabled={!picked || lines.length >= 100} className="h-10 px-3 rounded-lg border text-sm disabled:opacity-50" onClick={() => {
        if (!picked) return
        if (lines.some(l => l.product.storeProductId === picked.storeProductId)) { setError('Sản phẩm đã có trong quy tắc.'); return }
        setLines(current => [...current, { product: picked, target: '', priority: 'MEDIUM' }]); setPicked(null); setError(null)
      }}>Thêm sản phẩm</button></div>
      {lines.length > 0 && <div className="max-h-80 overflow-auto">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="sticky top-0 bg-surface-container-low"><tr>
            <th scope="col" className="p-3">Sản phẩm</th>
            <th scope="col" className="w-28 p-3">Tồn hiện tại</th>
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
      <div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={onClose} className="px-4 py-2 border rounded-lg">Hủy</button><button disabled={busy || selectedSeason?.status === 'CLOSED' || (!rule && (!selectedSeason || seasonsLoading || seasonsError))} className="px-4 py-2 bg-emerald-600 text-white rounded-lg disabled:opacity-50">{busy ? 'Đang lưu...' : 'Lưu quy tắc'}</button></div>
    </form>
  </ModalLayout></DetailModal>
}
