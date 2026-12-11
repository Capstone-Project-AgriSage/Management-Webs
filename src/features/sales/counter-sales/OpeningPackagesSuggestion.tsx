import { useEffect, useState } from 'react'
import { ApiError, describeError } from '@/api/client'
import { lotOpeningApi, type LotOpeningPlan } from '@/api/stockAdjustmentsApi'
import { usePermission } from '@/context/PermissionContext'
import { formatQty, formatDate, unitLabel } from '@/utils/units'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import type { CartItem } from './orderDraft'

export default function OpeningPackagesSuggestion({ item, items, onOpened }: { item: CartItem; items: CartItem[]; onOpened: () => void }) {
  const { has } = usePermission()
  const [plan, setPlan] = useState<LotOpeningPlan | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const quantity = items.filter(i => i.product.id === item.product.id && i.conversionToBase === 1).reduce((s, i) => s + i.quantity, 0)
  const whole = items.filter(i => i.product.id === item.product.id && i.conversionToBase > 1).reduce((s, i) => s + i.quantity * i.conversionToBase, 0)
  const permitted = has('INVENTORY.OPEN_PACKAGES')
  useEffect(() => {
    if (!permitted) return
    let active = true
    async function load() {
      setPlan(null); setError(''); setStale(false); setKey(crypto.randomUUID())
      try { const result = await lotOpeningApi.preview(item.product.id, quantity, whole); if (active) setPlan(result) }
      catch (e) { if (active) setError(describeError(e, 'Không tải được đề xuất mở bao.')) }
    }
    void load()
    return () => { active = false }
  }, [item.product.id, quantity, whole, permitted])
  if (!permitted) return <p className="mt-2 text-xs text-on-surface-variant">Cần người có quyền mở bao xác nhận bổ sung hàng lẻ.</p>
  const execute = async () => {
    if (!plan || busy || stale) return
    setBusy(true); setError('')
    try { await lotOpeningApi.execute(plan, key); setOpen(false); onOpened() }
    catch (e) { setError(describeError(e, 'Không mở được bao.')); if (e instanceof ApiError && e.status === 409) setStale(true) }
    finally { setBusy(false) }
  }
  const reload = async () => {
    setBusy(true); setError('')
    try { setPlan(await lotOpeningApi.preview(item.product.id, quantity, whole)); setKey(crypto.randomUUID()); setStale(false) }
    catch (e) { setError(describeError(e, 'Không tải được đề xuất.')) }
    finally { setBusy(false) }
  }
  return <div className="mt-2 text-xs">
    {plan && plan.lines.length > 0 && plan.shortage === 0 ? <>
      <p>Đề xuất mở {formatQty(plan.lines.reduce((s, l) => s + l.packageCount, 0))} {unitLabel(plan.packageUnit)} nguyên để bán từ lô có hạn dùng gần nhất.</p>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 font-semibold text-primary underline">Xem đề xuất mở {unitLabel(plan.packageUnit)}</button>
    </> : plan ? <p>{plan.shortage > 0 ? 'Không đủ bao nguyên khả dụng để bù hàng lẻ đang thiếu.' : 'Hàng lẻ đã thay đổi. Cập nhật lại tồn để tiếp tục.'}</p> : <p>{error || 'Đang tính số bao cần mở…'}</p>}
    {!open && (error || plan && plan.lines.length === 0) && <button type="button" disabled={busy} onClick={() => void reload()} className="mt-1 text-primary underline">Tải lại đề xuất</button>}
    {open && plan && <DetailModal open title={`Đề xuất mở ${unitLabel(plan.packageUnit)} để bán lẻ`} busy={busy} onClose={() => setOpen(false)} widthClassName="max-w-lg">
      <ModalLayout header={<h3 className="font-bold">Đề xuất mở {unitLabel(plan.packageUnit)} để bán lẻ</h3>} bodyClassName="space-y-4" footer={<div className="flex justify-end gap-3"><button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-lg border px-4 py-2">Hủy</button><button type="button" disabled={busy || stale || plan.shortage > 0 || !plan.lines.length} onClick={() => void execute()} className="rounded-lg bg-primary px-4 py-2 text-on-primary disabled:opacity-50">{busy ? 'Đang mở…' : `Xác nhận đã mở ${unitLabel(plan.packageUnit)}`}</button></div>}>
        <p className="font-semibold">{item.product.name}</p>
        <p>Cần bán lẻ {formatQty(plan.quantityBase)} {unitLabel(plan.baseUnit)}; hiện có {formatQty(plan.availableLoose)} {unitLabel(plan.baseUnit)} lẻ khả dụng.</p>
        <p className="text-sm text-on-surface-variant">Ưu tiên lô còn tối đa 30 ngày đến hạn, kể cả cần mở bao. Sau đó dùng hàng lẻ hiện có theo FEFO; chỉ mở thêm khi thiếu. Giữ lại bao nguyên cho các dòng hàng khác trong giỏ.</p>
        <ul className="space-y-2">{plan.lines.map(l => <li key={l.lotId} className="rounded-lg border border-outline-variant p-3"><strong>Lô {l.lotNumber ?? 'Không có số lô'}</strong><p className="text-sm">Hạn dùng: {l.expiryDate ? formatDate(l.expiryDate) : 'Không có hạn'} · Mở {formatQty(l.packageCount)} {unitLabel(plan.packageUnit)} × {formatQty(plan.conversion)} {unitLabel(plan.baseUnit)}</p></li>)}</ul>
        <p className="text-xs text-on-surface-variant">Chỉ xác nhận sau khi mở quy cách thực tế. Tổng tồn kho và giá trị tồn không thay đổi.</p>
        {error && <p role="alert" className="text-error">{error}</p>}
        {stale && <button type="button" disabled={busy} onClick={() => void reload()} className="text-primary underline">Tải lại đề xuất</button>}
      </ModalLayout>
    </DetailModal>}
  </div>
}
