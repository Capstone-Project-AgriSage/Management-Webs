import { MAX_COUNT, MAX_HORIZON_DAYS, MAX_TERM_DAYS } from '@/utils/debtLimits';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BellRing, CalendarClock, Lock, Percent, WalletCards, type LucideIcon } from 'lucide-react'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { usePageHeader } from '@/context/PageHeaderContext'
import { usePermission } from '@/context/PermissionContext'
import { useToast } from '@/context/ToastContext'
import { ApiError } from '@/api/client'
import { debtPolicyApi, type DebtPolicy, type ReminderInitializeResult } from '@/api/debtPolicyApi'
import { describeApiError } from '@/utils/apiError'
import { formatDay } from '@/utils/creditLabels'
import DebtPolicyHistory from './DebtPolicyHistory'
import './debts.css'

// FE_GUIDE_FLOW_3 §4.2: every debt rule the owner tunes in one place. Staff can read it; only the owner saves it and
// starts the reminders.

interface Values {
  defaultGraceDays: string
  remindBefore: string
  remindAfterFirst: string
  remindAfterSecond: string
  staffRolloverLimit: string
  ownerReviewAfterRollovers: string
  onTimeSeasonsForLimitRaise: string
  maxCreditTermDays: string
  maxTotalExtensionDays: string
  maxExtensionDaysPerRollover: string
  creditSuspensionWarningDays: string
  monthlyInterestRate: string
  overdueMonthlyRate: string
  defaultFreeMonths: string
  cutoffDay: string
  minimumPrincipal: string
  allowedMonths: string
  maxMoves: string
  maxAddedMonths: string
  maxTotalMonths: string
  overdueCreditBlockDays: string
  reason: string
}

const toValues = (p: DebtPolicy): Values => ({
  defaultGraceDays: String(p.defaultGraceDays),
  remindBefore: String(-p.reminderOffsets.n2),
  remindAfterFirst: String(p.reminderOffsets.n4),
  remindAfterSecond: String(p.reminderOffsets.n5),
  staffRolloverLimit: String(p.staffRolloverLimit),
  ownerReviewAfterRollovers: String(p.ownerReviewAfterRollovers),
  onTimeSeasonsForLimitRaise: String(p.onTimeSeasonsForLimitRaise),
  maxCreditTermDays: p.maxCreditTermDays === null ? '' : String(p.maxCreditTermDays),
  maxTotalExtensionDays: String(p.maxTotalExtensionDays),
  maxExtensionDaysPerRollover: p.maxExtensionDaysPerRollover == null ? '' : String(p.maxExtensionDaysPerRollover),
  creditSuspensionWarningDays: p.creditSuspensionWarningDays == null ? '' : String(p.creditSuspensionWarningDays),
  monthlyInterestRate: String(p.monthlyInterestRate ?? 0),
  overdueMonthlyRate: String(p.overdueMonthlyRate ?? 0),
  defaultFreeMonths: String(p.defaultFreeMonths ?? 1),
  cutoffDay: String(p.cutoffDay),
  minimumPrincipal: String(p.minimumPrincipal),
  allowedMonths: p.allowedMonths.join(','),
  maxMoves: String(p.installmentLimits?.maxMoves ?? ''),
  maxAddedMonths: String(p.installmentLimits?.maxAddedMonths ?? ''),
  maxTotalMonths: String(p.installmentLimits?.maxTotalMonths ?? ''),
  overdueCreditBlockDays: String(p.overdueCreditBlockDays ?? 7),
  reason: '',
})

/** Current server validation limit. */
const MAX_MONTHLY_RATE = 1.64

const whole = (text: string) => (text.trim() !== '' && Number.isInteger(Number(text)) ? Number(text) : null)

/** The server's rules (FE_GUIDE_FLOW_3 §4.2), in Vietnamese. An empty object means the form can be saved. */
function validatePolicy(v: Values): Partial<Record<keyof Values, string>> {
  const errors: Partial<Record<keyof Values, string>> = {}
  const grace = whole(v.defaultGraceDays)
  if (grace === null || grace < 0 || grace > 365) errors.defaultGraceDays = 'Số ngày nguyên từ 0 đến 365.'
  const before = whole(v.remindBefore)
  if (before === null || before < 1 || before > MAX_TERM_DAYS) errors.remindBefore = `Từ 1 đến ${MAX_TERM_DAYS} ngày trước hạn.`
  const first = whole(v.remindAfterFirst)
  if (first === null || first < 1 || first > MAX_TERM_DAYS) errors.remindAfterFirst = `Từ 1 đến ${MAX_TERM_DAYS} ngày sau hạn.`
  const second = whole(v.remindAfterSecond)
  if (second === null || (first !== null && second <= first)) errors.remindAfterSecond = 'Phải lớn hơn mốc nhắc lần đầu sau hạn.'
  else if (second > MAX_TERM_DAYS) errors.remindAfterSecond = `Tối đa ${MAX_TERM_DAYS} ngày sau hạn.`
  const staff = whole(v.staffRolloverLimit)
  if (staff === null || staff < 0 || staff > MAX_COUNT) errors.staffRolloverLimit = `Số lần từ 0 đến ${MAX_COUNT}.`
  const review = whole(v.ownerReviewAfterRollovers)
  if (review === null || review < Math.max(staff ?? 0, 1)) errors.ownerReviewAfterRollovers = 'Không nhỏ hơn số lần nhân viên được gia hạn và ít nhất 1.'
  else if (review > MAX_COUNT) errors.ownerReviewAfterRollovers = `Tối đa ${MAX_COUNT} lần.`
  const onTime = whole(v.onTimeSeasonsForLimitRaise)
  if (onTime === null || onTime < 1 || onTime > MAX_COUNT) errors.onTimeSeasonsForLimitRaise = `Từ 1 đến ${MAX_COUNT} vụ.`
  if (v.maxCreditTermDays.trim() !== '') {
    const cap = whole(v.maxCreditTermDays)
    if (cap === null || cap < 1 || cap > MAX_TERM_DAYS) errors.maxCreditTermDays = `Để trống nếu không giới hạn, hoặc từ 1 đến ${MAX_TERM_DAYS} ngày.`
  }
  const total = whole(v.maxTotalExtensionDays)
  if (total === null || total < 1 || total > MAX_HORIZON_DAYS) errors.maxTotalExtensionDays = `Từ 1 đến ${MAX_HORIZON_DAYS} ngày.`
  for (const [key, max] of [['maxExtensionDaysPerRollover', MAX_HORIZON_DAYS], ['creditSuspensionWarningDays', MAX_TERM_DAYS]] as const) {
    const value = whole(v[key])
    if (v[key].trim() !== '' && (value === null || value < 1 || value > max)) errors[key] = `Để trống để không áp dụng, hoặc nhập từ 1 đến ${max} ngày.`
  }
  for (const key of ['maxMoves', 'maxAddedMonths', 'maxTotalMonths'] as const) {
    if (!v[key].trim()) continue
    const limit = whole(v[key])
    if (limit === null || limit < 0 || limit > 2147483647) errors[key] = 'Nhập số nguyên không âm hợp lệ.'
    else if (key === 'maxTotalMonths' && limit < Math.max(...v.allowedMonths.split(',').map(Number))) {
      errors[key] = 'Tổng thời hạn phải đủ cho kỳ hạn dài nhất đã chọn.'
    }
  }
  const free = whole(v.defaultFreeMonths)
  if (free === null || free < 0 || free > 3) errors.defaultFreeMonths = 'Nhập từ 0 đến 3 tháng.'
  const cutoff = whole(v.cutoffDay)
  if (!cutoff || cutoff < 1 || cutoff > 31) errors.cutoffDay = 'Chọn ngày từ 1 đến 31.'
  const minimum = whole(v.minimumPrincipal)
  if (!minimum || minimum < 1 || minimum > 999999999999) errors.minimumPrincipal = 'Nhập số đồng nguyên dương, tối đa 12 chữ số.'
  if (!v.allowedMonths) errors.allowedMonths = 'Chọn ít nhất một kỳ hạn.'
  const block = whole(v.overdueCreditBlockDays)
  if (block === null || block < 0 || block > MAX_TERM_DAYS) errors.overdueCreditBlockDays = `Số ngày nguyên từ 0 đến ${MAX_TERM_DAYS}.`
  for (const key of ['monthlyInterestRate', 'overdueMonthlyRate'] as const) {
    const rate = Number(v[key])
    if (v[key].trim() === '' || !(rate >= 0 && rate <= MAX_MONTHLY_RATE) || Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-7) errors[key] = `Từ 0 đến ${MAX_MONTHLY_RATE} % một tháng, tối đa hai số lẻ.`
  }
  return errors
}

const input = 'w-full h-10 px-3 rounded-lg border text-sm text-slate-900 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:bg-slate-50 disabled:text-slate-500'

export default function DebtPolicyPage() {
  const { has } = usePermission()
  usePageHeader({ title: 'Chính sách công nợ', subtitle: has('DEBT_POLICY.MANAGE') ? 'Quy tắc gia hạn, nhắc nợ và hạn trả của cửa hàng' : 'Quy tắc gia hạn, nhắc nợ và hạn trả của cửa hàng (chỉ xem)' })
  return <DebtPolicyPanel />
}

export function DebtPolicyPanel({ popup }: { popup?: { open: boolean; onClose: () => void } }) {
  const { has } = usePermission()
  const canManage = has('DEBT_POLICY.MANAGE')
  const { showToast } = useToast()

  const [policy, setPolicy] = useState<DebtPolicy | null>(null)
  const [values, setValues] = useState<Values | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [preview, setPreview] = useState<ReminderInitializeResult | null>(null)
  const [reminderBusy, setReminderBusy] = useState(false)

  const apply = (next: DebtPolicy) => { setPolicy(next); setValues(toValues(next)); setTouched(false) }

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { apply(await debtPolicyApi.get()) } catch (err) { setLoadError(describeApiError(err, 'Không tải được chính sách công nợ')) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  const errors = useMemo(() => (values ? validatePolicy(values) : {}), [values])
  const dirty = !!policy && !!values && JSON.stringify({ ...values, reason: '' }) !== JSON.stringify(toValues(policy))
  const set = (key: keyof Values, value: string) => setValues(prev => (prev ? { ...prev, [key]: value } : prev))

  const save = async () => {
    if (!policy || !values || saving) return
    setTouched(true)
    const invalid = Object.keys(errors)[0]
    if (invalid) {
      const field = document.getElementById(`policy-${invalid}`)
      const group = field?.closest('details')
      if (group) group.open = true
      field?.focus()
      return
    }
    if (!values.reason.trim()) {
      showToast('Nhập lý do thay đổi chính sách.', 'error')
      document.getElementById('policy-reason')?.focus()
      return
    }
    setSaving(true)
    try {
      const saved = await debtPolicyApi.update({
        defaultGraceDays: Number(values.defaultGraceDays),
        reminderOffsets: { n2: -Number(values.remindBefore), n4: Number(values.remindAfterFirst), n5: Number(values.remindAfterSecond) },
        staffRolloverLimit: Number(values.staffRolloverLimit),
        ownerReviewAfterRollovers: Number(values.ownerReviewAfterRollovers),
        onTimeSeasonsForLimitRaise: Number(values.onTimeSeasonsForLimitRaise),
        maxCreditTermDays: values.maxCreditTermDays.trim() === '' ? null : Number(values.maxCreditTermDays),
        maxTotalExtensionDays: Number(values.maxTotalExtensionDays),
        maxExtensionDaysPerRollover: values.maxExtensionDaysPerRollover.trim() === '' ? null : Number(values.maxExtensionDaysPerRollover),
        creditSuspensionWarningDays: values.creditSuspensionWarningDays.trim() === '' ? null : Number(values.creditSuspensionWarningDays),
        monthlyInterestRate: Number(values.monthlyInterestRate),
        overdueMonthlyRate: Number(values.overdueMonthlyRate),
        defaultFreeMonths: Number(values.defaultFreeMonths),
        cutoffDay: Number(values.cutoffDay),
        minimumPrincipal: Number(values.minimumPrincipal),
        installmentLimits: {
          maxMoves: whole(values.maxMoves),
          maxAddedMonths: whole(values.maxAddedMonths),
          maxTotalMonths: whole(values.maxTotalMonths),
        },
        allowedMonths: values.allowedMonths.split(',').map(Number),
        overdueCreditBlockDays: Number(values.overdueCreditBlockDays),
        version: policy.version,
        ...(values.reason.trim() ? { reason: values.reason.trim() } : {}),
      })
      apply(saved)
      showToast('Đã lưu chính sách công nợ', 'success')
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        showToast('Chính sách vừa được người khác sửa. Đã tải lại bản mới, hãy kiểm tra rồi lưu lại.', 'error')
        await load()
      } else showToast(describeApiError(err), 'error')
    } finally { setSaving(false) }
  }

  const openReminderPreview = async () => {
    setReminderBusy(true)
    try { setPreview(await debtPolicyApi.initializeReminders(true)) } catch (err) { showToast(describeApiError(err), 'error') } finally { setReminderBusy(false) }
  }
  const startReminders = async () => {
    setReminderBusy(true)
    try {
      const result = await debtPolicyApi.initializeReminders(false)
      setPreview(null)
      showToast(result.alreadyStarted ? 'Nhắc nợ đã được bắt đầu từ trước' : `Đã bắt đầu nhắc nợ từ ${formatDay(result.startDate)}`, 'success')
      await load()
    } catch (err) { showToast(describeApiError(err), 'error') } finally { setReminderBusy(false) }
  }

  const field = (key: keyof Values, labelText: string, hint: string, unit?: string, placeholder?: string): ReactNode => {
    if (!values) return null
    const error = touched ? errors[key] : undefined
    return (
      <div className="space-y-1">
        <label htmlFor={`policy-${key}`} className="text-xs font-medium text-slate-600">{labelText}</label>
        <div className="relative">
          <input id={`policy-${key}`} type="number" inputMode="numeric" value={values[key]} disabled={!canManage || saving}
            step={unit === '%' ? '0.01' : '1'} placeholder={placeholder} onChange={e => set(key, e.target.value)} aria-invalid={!!error} aria-describedby={`policy-${key}-${error ? 'error' : 'hint'}`}
            className={`${input} ${unit ? 'pr-14' : ''} ${error ? 'border-rose-300' : 'border-slate-200'}`} />
          {unit && values[key] !== '' && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">{unit}</span>}
        </div>
        {error ? <p id={`policy-${key}-error`} className="text-xs text-rose-600">{error}</p> : <p id={`policy-${key}-hint`} className="text-xs leading-4 text-slate-500">{hint}</p>}
      </div>
    )
  }

  const section = (Icon: LucideIcon, title: string, description: string, children: ReactNode, columns = 2) => (
    <details className="debt-policy-section" open={title === 'Kỳ hạn và gia hạn thanh toán'}>
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">
        <Icon size={17} aria-hidden="true" className="mx-2 inline text-emerald-700" />{title}
      </summary>
      <p className="mb-4 mt-1 text-xs text-slate-500 sm:pl-12">{description}</p>
      <div className={`grid grid-cols-1 gap-4 sm:pl-12 ${columns === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>{children}</div>
    </details>
  )

  const rule = (title: string, value: string) => <div className="space-y-1"><p className="text-xs font-medium text-slate-600">{title}</p><p className="flex min-h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{value}</p></div>

  const header = (
        <div className="debt-policy-header flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="text-base font-semibold text-slate-900">Cấu hình công nợ</h2>
          </div>
          {canManage && <button type="button" disabled={(!dirty && !policy?.isDefault) || saving} onClick={() => void save()} className="h-9 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</button>}
        </div>
  )
  const frame = (content: ReactNode) => popup ? (
    <DetailModal open={popup.open} onClose={popup.onClose} title="Cấu hình công nợ" busy={saving || reminderBusy} widthClassName="max-w-4xl">
      <ModalLayout header={header} bodyClassName="space-y-4">{content}</ModalLayout>
    </DetailModal>
  ) : content

  if (loading && !policy) return frame(<div role="status" className="mx-auto max-w-[1100px] p-space-md text-sm text-slate-500">Đang tải chính sách công nợ…</div>)
  if (!policy || !values) return frame(
    <div role="alert" className="mx-auto max-w-[1100px] p-space-md">
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{loadError || 'Không tải được chính sách công nợ'}
        <button type="button" className="ml-3 underline" onClick={() => void load()}>Thử lại</button></div>
    </div>
  )

  const warningDays = whole(values.creditSuspensionWarningDays)
  const handlingDays = Math.min(Number(values.remindAfterSecond), warningDays !== null && warningDays > 0 ? warningDays : Infinity)

  return frame(
    <div className="debt-policy mx-auto flex w-full max-w-[960px] flex-col gap-4">
      <div className={popup ? 'bg-white' : 'overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm'}>
        {!popup && header}
        <div className={popup ? '' : 'px-5'}>
          {policy.isDefault && <p className="pt-4 text-xs text-slate-500">Đang dùng chính sách mặc định. Lưu để áp dụng cấu hình cho cửa hàng.</p>}
          {!canManage && <p className="flex items-center gap-2 pt-4 text-xs text-slate-500"><Lock size={14} />Chỉ Chủ cửa hàng được sửa chính sách này.</p>}
          {section(CalendarClock, 'Kỳ hạn và gia hạn thanh toán', 'Quy định thời gian mua chịu và quyền gia hạn.', <>
            {field('defaultGraceDays', 'Ân hạn sau thu hoạch', 'Áp dụng mặc định cho vụ mới.', 'ngày')}
            {field('maxCreditTermDays', 'Kỳ hạn mua chịu tối đa', 'Để trống nếu không giới hạn kỳ hạn.', 'ngày', 'Không giới hạn')}
            {field('staffRolloverLimit', 'Số lần nhân viên được gia hạn', 'Vượt số lần này cần chủ cửa hàng xử lý.', 'lần')}
            {field('maxExtensionDaysPerRollover', 'Số ngày gia hạn tối đa mỗi lần', 'Tính từ hạn hiện tại đến hạn của vụ đích.', 'ngày', 'Không giới hạn')}
            {field('maxTotalExtensionDays', 'Tổng thời gian gia hạn tối đa', 'Tính từ hạn gốc của khoản nợ.', 'ngày')}
            {rule('Vượt quyền gia hạn', 'Chủ cửa hàng phê duyệt')}
          </>)}
          {section(BellRing, 'Nhắc nợ và xử lý quá hạn', 'Quy định thời điểm nhắc nợ và xử lý khách hàng quá hạn.', <>
            {field('remindBefore', 'Nhắc trước hạn', 'Trước ngày đến hạn.', 'ngày')}
            {field('remindAfterFirst', 'Nhắc quá hạn lần 1', 'Tính từ ngày đến hạn.', 'ngày')}
            {field('remindAfterSecond', 'Nhắc quá hạn lần 2', 'Tính từ ngày đến hạn.', 'ngày')}
            {field('overdueCreditBlockDays', 'Chặn mua chịu khi quá hạn trên', 'Khách vẫn mua trả ngay được; chủ cửa hàng có thể duyệt ngoại lệ từng đơn. 0 = chặn từ ngày đầu quá hạn.', 'ngày')}
            {field('creditSuspensionWarningDays', 'Cảnh báo tạm ngừng mua chịu sau', 'Chỉ cảnh báo; chủ cửa hàng quyết định tạm ngừng.', 'ngày', 'Không áp dụng')}
            {rule('Chuyển chủ cửa hàng xử lý', `${handlingDays || '—'} ngày quá hạn`)}
            {field('ownerReviewAfterRollovers', 'Chủ cửa hàng xem lại sau', 'Đưa khoản nợ vào mục Cần quyết định.', 'lần')}
          </>, 3)}
          {section(CalendarClock, 'Lịch mua chịu', 'Áp dụng cho đơn mới. Lịch thực tế tính từ ngày nhận hàng.', <>
            {field('cutoffDay', 'Ngày chốt cuối tháng', 'Nhận sau ngày này thì trả cuối tháng tiếp theo.', 'ngày')}
            {field('minimumPrincipal', 'Gốc tối thiểu mỗi kỳ', 'Áp dụng khi chia trả góp.', 'đ')}
            <fieldset id="policy-allowedMonths" tabIndex={-1} disabled={!canManage || saving}>
              <legend className="text-sm font-medium">Kỳ hạn trả góp (tháng)</legend>
              <div className="flex flex-wrap gap-3 py-2">{[2, 3, 6, 9, 12].map(n => {
                const selected = values.allowedMonths.split(',').filter(Boolean).map(Number)
                return <label key={n}><input type="checkbox" checked={selected.includes(n)}
                  onChange={e => set('allowedMonths', (e.target.checked ? [...selected, n] : selected.filter(x => x !== n)).sort((a, b) => a - b).join(','))} /> {n}</label>
              })}</div>
              {!values.allowedMonths && <p role="alert">Chọn ít nhất một kỳ hạn.</p>}
            </fieldset>
          </>)}
          {section(CalendarClock, 'Giãn lịch trả góp', 'Áp dụng cho đơn mới. Để trống nếu cửa hàng chưa đặt giới hạn bổ sung.', <>
            {field('maxMoves', 'Số lần giãn tối đa', 'Nhập 0 để không cho giãn.', 'lần')}
            {field('maxAddedMonths', 'Tổng thời gian giãn tối đa', 'Cộng tất cả lần giãn.', 'tháng')}
            {field('maxTotalMonths', 'Tổng thời hạn trả góp', 'Bao gồm cả thời gian giãn.', 'tháng')}
          </>, 3)}
          {section(Percent, 'Lãi mua chịu', 'Mức mới chỉ áp dụng cho đơn đặt sau khi lưu; khoản nợ đang có giữ mức cũ.', <>
            {field('defaultFreeMonths', 'Miễn lãi mặc định', 'Áp dụng khi hạng dùng số tháng miễn lãi của cửa hàng.', 'tháng')}
            {field('monthlyInterestRate', 'Lãi trong kỳ mỗi tháng', 'Trả góp và trả cuối vụ, sau các tháng miễn lãi. Trả cuối tháng không lãi.', '%')}
            {field('overdueMonthlyRate', 'Lãi trả trễ mỗi tháng', 'Tính theo số ngày trễ trên phần gốc trễ.', '%')}
          </>)}
          {section(WalletCards, 'Chính sách tín dụng', 'Thiết lập điều kiện đề xuất điều chỉnh hạn mức mua chịu.', <>
            {field('onTimeSeasonsForLimitRaise', 'Số vụ trả đúng hạn để đề xuất tăng hạn mức', 'Hệ thống đề xuất khi đạt số vụ liên tiếp này.', 'vụ')}
            {rule('Điều chỉnh hạn mức', 'Chủ cửa hàng phê duyệt')}
          </>)}
          {canManage && <div className="flex flex-wrap items-end gap-3 border-t border-slate-200 py-4">
            <div className="min-w-0 flex-1 space-y-1"><label htmlFor="policy-reason" className="text-xs font-medium text-slate-600">Lý do thay đổi (bắt buộc)</label><input id="policy-reason" type="text" maxLength={1000} value={values.reason} disabled={saving} onChange={e => set('reason', e.target.value)} className={`${input} border-slate-200`} /></div>
            <button type="button" disabled={!dirty || saving} onClick={() => { setValues(toValues(policy)); setTouched(false) }} className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50">Hoàn tác</button>
          </div>}
          {has('AUDIT.READ') && <DebtPolicyHistory revision={policy.version} />}
        </div>
      </div>
      {policy.remindersStartDate === null ? (
        <div role="status" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <div className="flex items-start gap-3"><BellRing size={20} className="mt-0.5 shrink-0" />
            <div className="text-sm"><p className="font-semibold">Nhắc nợ chưa bắt đầu</p>
              <p className="mt-0.5">Hệ thống chưa gửi nhắc nợ nào cho nông dân. {canManage ? 'Chủ cửa hàng bắt đầu một lần; ngày bắt đầu không đổi được.' : 'Hãy báo chủ cửa hàng bắt đầu nhắc nợ.'}</p></div></div>
          {canManage && <button type="button" disabled={reminderBusy} onClick={() => void openReminderPreview()} className="h-9 shrink-0 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">{reminderBusy ? 'Đang kiểm tra…' : 'Bắt đầu nhắc nợ'}</button>}
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3 text-sm text-slate-700"><BellRing size={16} className="text-emerald-700" />Nhắc nợ đã bắt đầu từ <strong className="tabular-nums text-slate-900">{formatDay(policy.remindersStartDate)}</strong>.</p>
      )}

      <ConfirmModal open={preview !== null} title="Bắt đầu nhắc nợ?" confirmLabel="Bắt đầu nhắc nợ" busy={reminderBusy} onClose={() => setPreview(null)} onConfirm={() => void startReminders()}
        message={preview && (preview.alreadyStarted ? 'Nhắc nợ đã được bắt đầu từ trước.' : <>Nhắc nợ sẽ bắt đầu từ hôm nay (<strong>{formatDay(preview.startDate)}</strong>). Ngày này đặt một lần và không đổi được.</>)}>
        {preview && !preview.alreadyStarted && (
          <div className="space-y-2 text-sm text-slate-700">
            <p>{preview.farmers} nông dân, {preview.activeGroups} nhóm nợ đang theo dõi; {preview.groupsWithLaterMilestones} nhóm sẽ được nhắc từ nay.</p>
            {preview.skippedTotal > 0
              ? <p>Có <strong>{preview.skippedTotal}</strong> mốc nhắc cũ sẽ được bỏ qua, không gửi bù ({Object.entries(preview.skipped).filter(([, n]) => n > 0).map(([k, n]) => `${k}: ${n}`).join(', ')}). Các khoản nợ đó vẫn hiện đầy đủ trên màn công nợ.</p>
              : <p>Không có mốc nhắc cũ nào bị bỏ qua.</p>}
            <p className="text-xs text-slate-500">Khoản nợ đã qua mốc quá hạn lần hai trước ngày bắt đầu không được nhắc tự động; xem ở mục "Cần quyết định" và nhắc riêng.</p>
          </div>
        )}
      </ConfirmModal>
    </div>
  )
}
