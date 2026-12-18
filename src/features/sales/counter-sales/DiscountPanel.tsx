import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import ProductThumb from '@/components/ui/ProductThumb'
import { useAuth } from '@/context/AuthContext'
import { counterDiscountPolicyApi, type CounterDiscountPolicy } from '@/api/counterDiscountPolicyApi'
import { describeError } from '@/api/client'
import { formatVnd } from '@/utils/money'
import { discountedUnitPrice, type CartItem } from './orderDraft'

const reasons = ['Giữ chân khách hàng', 'Khách hàng thân thiết', 'Mua số lượng lớn', 'Lý do khác']
const inputClass = 'w-full rounded-lg border border-outline-variant bg-surface px-3 py-2 text-sm'
export default function DiscountPanel({ item, listed, onApply, onClose }: {
  item: CartItem; listed: number; onApply: (discount: NonNullable<CartItem['discount']>) => void; onClose: () => void
}) {
  const { currentRole } = useAuth()
  const owner = currentRole === 'agent'
  const staff = currentRole === 'sales_staff'
  const [policy, setPolicy] = useState<CounterDiscountPolicy | null>(null)
  const [limit, setLimit] = useState('')
  const [policyBusy, setPolicyBusy] = useState(false)
  const [policyError, setPolicyError] = useState('')
  const [policyMessage, setPolicyMessage] = useState('')
  const [type, setType] = useState<'PERCENT' | 'AMOUNT'>(item.discount?.type ?? 'PERCENT')
  const [value, setValue] = useState(item.discount ? String(item.discount.value) : '')
  const [reason, setReason] = useState(item.discount ? reasons.includes(item.discount.reason) ? item.discount.reason : 'Lý do khác' : '')
  const [otherReason, setOtherReason] = useState(item.discount && !reasons.includes(item.discount.reason) ? item.discount.reason : '')
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let active = true
    counterDiscountPolicyApi.get().then(p => { if (active) { setPolicy(p); setLimit(String(p.staffMaxDiscountPercent)); setPolicyError('') } })
      .catch(e => { if (active) setPolicyError(describeError(e, 'Không tải được giới hạn giảm giá.')) })
    return () => { active = false }
  }, [reload])
  const number = Number(value)
  const discountReason = reason === 'Lý do khác' ? otherReason.trim() : reason
  const amount = type === 'PERCENT' ? listed * number / 100 : number
  const finalPrice = discountedUnitPrice(listed, { type, value: number, reason: discountReason })
  const maximum = staff ? policy?.staffMaxDiscountPercent : 100
  const invalid = (type === 'AMOUNT' && !Number.isSafeInteger(number)) || !value.trim() || !Number.isFinite(number) || number <= 0 || Math.abs(number * 100 - Math.round(number * 100)) > 1e-6
    ? 'Nhập mức giảm lớn hơn 0: tiền nguyên đồng, phần trăm tối đa 2 số lẻ.'
    : amount >= listed || finalPrice <= 0 ? 'Giá sau giảm phải lớn hơn 0.'
    : staff && (maximum == null || amount * 100 > listed * maximum + 1e-7) ? `Mức giảm vượt giới hạn ${maximum ?? 'chưa xác định'}% của nhân viên.`
    : finalPrice >= listed ? 'Mức giảm quá nhỏ.' : null
  const savePolicy = async () => {
    if (!owner || !policy || policyBusy) return
    const next = Number(limit)
    if (!limit.trim() || !Number.isFinite(next) || next < 0 || next > 100 || Math.abs(next * 100 - Math.round(next * 100)) > 1e-6) {
      setPolicyError('Giới hạn phải từ 0 đến 100%, tối đa 2 chữ số thập phân.'); return
    }
    setPolicyBusy(true); setPolicyError(''); setPolicyMessage('')
    try { const p = await counterDiscountPolicyApi.update(next, policy.updatedAt); setPolicy(p); setLimit(String(p.staffMaxDiscountPercent)); setPolicyMessage('Đã lưu giới hạn giảm giá của nhân viên.') }
    catch (e) { setPolicyError(describeError(e, 'Không lưu được giới hạn giảm giá.')) }
    finally { setPolicyBusy(false) }
  }
  return <section aria-label="Giảm giá sản phẩm" className="flex h-full min-h-0 flex-col">
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-outline-variant px-5 py-4"><h3 className="text-lg font-bold">Giảm giá sản phẩm</h3><button type="button" aria-label="Quay lại đơn đang soạn" disabled={policyBusy} onClick={onClose} className="rounded-lg p-2 text-on-surface-variant hover:bg-surface-container"><X size={20} /></button></header>
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <div className="flex items-center gap-3"><ProductThumb src={item.product.imageUrl} alt={item.product.name} className="size-12 rounded-lg" /><div className="min-w-0 flex-1"><p className="font-semibold">{item.product.name}</p><p className="text-sm text-on-surface-variant">{item.packagingName} · Số lượng: {item.quantity}</p></div><strong className="whitespace-nowrap">{formatVnd(listed)}</strong></div>
      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">Hình thức giảm giá</legend><div className="flex gap-2">{([['PERCENT', 'Phần trăm (%)'], ['AMOUNT', 'Số tiền (đ)']] as const).map(([v, label]) => <button key={v} type="button" aria-pressed={type === v} className={`rounded-lg border px-3 py-2 text-sm ${type === v ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-outline-variant'}`} onClick={() => { setType(v); setValue('') }}>{label}</button>)}</div></fieldset>
      <label className="block space-y-1 text-sm">Mức giảm {type === 'PERCENT' ? '(%)' : `mỗi ${item.packagingName} (đ)`}<input aria-label="Mức giảm giá" className={inputClass} type="number" min={0} step="0.01" value={value} onChange={e => setValue(e.target.value)} /></label>
      <p className="text-sm text-on-surface-variant">Giới hạn giảm giá của nhân viên: <strong>{policy ? `${policy.staffMaxDiscountPercent}%` : 'Đang tải…'}</strong></p>
      {owner && <section className="rounded-xl border border-outline-variant bg-surface-container-low p-3 space-y-2" aria-label="Cấu hình giới hạn giảm giá nhân viên"><h4 className="text-sm font-semibold">Cấu hình giới hạn của nhân viên</h4><div className="flex flex-wrap items-end gap-2"><label className="min-w-40 flex-1 text-sm">Giảm tối đa (%)<input aria-label="Giới hạn giảm giá tối đa của nhân viên" className={inputClass} type="number" min={0} max={100} step="0.01" value={limit} disabled={!policy || policyBusy} onChange={e => { setLimit(e.target.value); setPolicyMessage('') }} /></label><button type="button" className="rounded-lg border border-primary px-3 py-2 text-sm font-semibold text-primary disabled:opacity-50" disabled={!policy || policyBusy} onClick={() => void savePolicy()}>{policyBusy ? 'Đang lưu…' : 'Lưu giới hạn'}</button></div><p className="text-xs text-on-surface-variant">0%: nhân viên không được giảm giá. Giới hạn áp dụng cho cả phần trăm và số tiền.</p>{policyMessage && <p role="status" className="text-sm text-primary">{policyMessage}</p>}</section>}
      {policyError && <p role="alert" className="text-sm text-error">{policyError} <button type="button" className="underline" onClick={() => { setPolicy(null); setReload(n => n + 1) }}>Tải lại cấu hình</button></p>}
      <fieldset className="space-y-2"><legend className="mb-2 text-sm font-semibold">Lý do giảm giá *</legend>{reasons.map(r => <label key={r} className="flex items-center gap-2 text-sm"><input type="radio" name="discount-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />{r}</label>)}{reason === 'Lý do khác' && <textarea aria-label="Lý do giảm giá khác" className={inputClass} maxLength={500} rows={2} value={otherReason} onChange={e => setOtherReason(e.target.value)} placeholder="Nhập lý do giảm giá…" />}</fieldset>
      <dl className="space-y-2 border-t border-outline-variant pt-3 text-sm"><div className="flex justify-between"><dt>Giá niêm yết</dt><dd>{formatVnd(listed)}</dd></div><div className="flex justify-between"><dt>Tiền giảm</dt><dd className="text-error">{Number.isFinite(finalPrice) && value.trim() ? formatVnd(-(listed - finalPrice)) : '—'}</dd></div><div className="flex justify-between text-base font-bold"><dt>Giá sau giảm</dt><dd className="text-primary">{Number.isFinite(finalPrice) && value.trim() ? formatVnd(finalPrice) : formatVnd(listed)}</dd></div>{item.quantity > 1 && <div className="flex justify-between"><dt>Thành tiền ({item.quantity} {item.packagingName})</dt><dd>{Number.isFinite(finalPrice) ? formatVnd(finalPrice * item.quantity) : '—'}</dd></div>}</dl>
      {value.trim() && <p role={invalid ? 'alert' : 'status'} className={`text-sm ${invalid ? 'text-error' : 'text-primary'}`}>{invalid || (staff ? 'Trong giới hạn giảm giá được phép.' : 'Chủ cửa hàng có thể giảm vượt giới hạn của nhân viên.')}</p>}
    </div>
    <footer className="flex shrink-0 gap-3 border-t border-outline-variant p-4"><button type="button" className="rounded-lg border border-outline-variant px-4 py-2" disabled={policyBusy} onClick={onClose}>Hủy</button><button type="button" className="flex-1 rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary disabled:opacity-50" disabled={!!invalid || !discountReason || discountReason.length > 500 || !policy || policyBusy} onClick={() => { if (!invalid && discountReason) onApply({ type, value: number, reason: discountReason }) }}>Áp dụng giảm giá</button></footer>
  </section>
}
