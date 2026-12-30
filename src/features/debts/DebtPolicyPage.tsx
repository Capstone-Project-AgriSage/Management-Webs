import { Link, useBlocker } from 'react-router-dom'
import { formatVnd } from '@/utils/money'
import { MAX_COUNT, MAX_HORIZON_DAYS, MAX_TERM_DAYS } from '@/utils/debtLimits';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { BellRing, Lock } from 'lucide-react'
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

const policyTabs = [
  { id: 'payment', label: 'Chính sách trả nợ' },
  { id: 'reminders', label: 'Nhắc nợ và quá hạn' },
  { id: 'extensions', label: 'Gia hạn' },
  { id: 'limits', label: 'Hạn mức tín dụng' },
] as const
type PolicyTab = typeof policyTabs[number]['id']
const fieldTab = (key: string): PolicyTab => {
  if (['remindBefore', 'remindAfterFirst', 'remindAfterSecond', 'overdueCreditBlockDays', 'creditSuspensionWarningDays', 'ownerReviewAfterRollovers'].includes(key)) return 'reminders'
  if (['staffRolloverLimit', 'maxExtensionDaysPerRollover', 'maxTotalExtensionDays', 'maxMoves', 'maxAddedMonths', 'maxTotalMonths'].includes(key)) return 'extensions'
  return key === 'onTimeSeasonsForLimitRaise' ? 'limits' : 'payment'
}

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
  const [activeTab, setActiveTab] = useState<PolicyTab>('payment')

  const apply = (next: DebtPolicy) => { setPolicy(next); setValues(toValues(next)); setTouched(false) }

  const load = useCallback(async () => {
    setLoading(true); setLoadError('')
    try { apply(await debtPolicyApi.get()) } catch (err) { setLoadError(describeApiError(err, 'Không tải được chính sách công nợ')) } finally { setLoading(false) }
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  const errors = useMemo(() => (values ? validatePolicy(values) : {}), [values])
  const dirty = !!policy && !!values && JSON.stringify({ ...values, reason: '' }) !== JSON.stringify(toValues(policy))
  const unsaved = dirty && (popup?.open ?? true)
  const blocker = useBlocker(unsaved)
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
  const set = (key: keyof Values, value: string) => setValues(prev => (prev ? { ...prev, [key]: value } : prev))

  const save = async () => {
    if (!policy || !values || saving) return
    setTouched(true)
    const invalid = Object.keys(errors)[0]
    if (invalid) {
      setActiveTab(fieldTab(invalid))
      requestAnimationFrame(() => {
        const field = document.getElementById(`policy-${invalid}`)
        const group = field?.closest('details')
        if (group) group.open = true
        field?.focus()
      })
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
          <input id={`policy-${key}`} type={key === 'minimumPrincipal' ? 'text' : 'number'} inputMode={unit === '%' ? 'decimal' : 'numeric'} value={key === 'minimumPrincipal' && values[key] ? Number(values[key]).toLocaleString('vi-VN') : values[key]} disabled={!canManage || saving}
            step={unit === '%' ? '0.01' : '1'} placeholder={placeholder} onChange={e => set(key, key === 'minimumPrincipal' ? e.target.value.replace(/\D/g, '') : e.target.value)} aria-invalid={!!error} aria-describedby={`policy-${key}-${error ? 'error' : 'hint'}`}
            className={`${input} ${unit ? 'pr-14' : ''} ${error ? 'border-rose-300' : 'border-slate-200'}`} />
          {unit && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">{unit}</span>}
        </div>
        {error ? <p id={`policy-${key}-error`} className="text-xs text-rose-600">{error}</p> : <p id={`policy-${key}-hint`} className="text-xs leading-4 text-slate-500">{hint}</p>}
      </div>
    )
  }

  const advanced = (children: ReactNode) => (
    <details className="debt-policy-section border-t border-slate-200">
      <summary className="cursor-pointer py-2 text-sm font-semibold text-slate-700">Nâng cao</summary>
      <div className="grid grid-cols-1 gap-4 py-3 sm:grid-cols-2">{children}</div>
    </details>
  )
  const note = (text: string) => <p className="text-xs leading-5 text-slate-500 sm:col-span-2">{text}</p>
  const header = (
    <div className="debt-policy-header border-b border-slate-200 px-5 py-4">
      <h2 className="text-base font-semibold text-slate-900">Cấu hình công nợ</h2>
    </div>
  )
  const saveBar = canManage && dirty && values && (
    <div className="flex w-full flex-wrap items-end gap-3 border-t border-slate-200 bg-white p-4">
      <div className="min-w-[180px] flex-1 space-y-1">
        <label htmlFor="policy-reason" className="text-xs font-medium text-slate-600">Lý do thay đổi (bắt buộc)</label>
        <input id="policy-reason" type="text" maxLength={1000} value={values.reason} disabled={saving} onChange={e => set('reason', e.target.value)} className={`${input} border-slate-200`} />
      </div>
      <button type="button" disabled={saving} onClick={() => { if (policy) apply(policy) }} className="h-10 rounded-lg border border-slate-200 px-3 text-sm text-slate-600 hover:bg-slate-50 disabled:opacity-50">Hủy thay đổi</button>
      <button type="button" disabled={saving} onClick={() => void save()} className="h-10 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu cấu hình'}</button>
    </div>
  )
  const frame = (content: ReactNode) => popup ? (
    <DetailModal open={popup.open} onClose={popup.onClose} title="Cấu hình công nợ" busy={saving || reminderBusy} widthClassName="max-w-4xl">
      <ModalLayout header={header} footer={saveBar} bodyClassName="space-y-4">{content}</ModalLayout>
    </DetailModal>
  ) : content

  if (loading && !policy) return frame(<div role="status" className="mx-auto max-w-[1100px] p-space-md text-sm text-slate-500">Đang tải chính sách công nợ…</div>)
  if (!policy || !values) return frame(
    <div role="alert" className="mx-auto max-w-[1100px] p-space-md">
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{loadError || 'Không tải được chính sách công nợ'}
        <button type="button" className="ml-3 underline" onClick={() => void load()}>Thử lại</button></div>
    </div>
  )

  const months = Number(values.allowedMonths.split(',')[0])
  const sharedInterest = `Miễn lãi ${values.defaultFreeMonths || '0'} tháng đầu, sau đó tính ${values.monthlyInterestRate || '0'}%/tháng nếu hạng khách không có quy định riêng.`
  const exampleDue = new Date(Date.UTC(2027, 2, 1 + Number(values.defaultGraceDays)))
  const warningDays = whole(values.creditSuspensionWarningDays)
  const handlingDays = Math.min(Number(values.remindAfterSecond), warningDays !== null && warningDays > 0 ? warningDays : Infinity)

  const reminderStatus = (
    policy.remindersStartDate === null ? (
        <div role="status" className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <div className="flex items-start gap-3"><BellRing size={20} className="mt-0.5 shrink-0" />
            <div className="text-sm"><p className="font-semibold">Nhắc nợ chưa bắt đầu</p>
              <p className="mt-0.5">Hệ thống chưa gửi nhắc nợ nào cho nông dân. {canManage ? 'Chủ cửa hàng bắt đầu một lần; ngày bắt đầu không đổi được.' : 'Hãy báo chủ cửa hàng bắt đầu nhắc nợ.'}</p></div></div>
          {canManage && <button type="button" disabled={reminderBusy || dirty} title={dirty ? 'Lưu hoặc hủy thay đổi trước khi bắt đầu nhắc nợ' : undefined} onClick={() => void openReminderPreview()} className="h-9 shrink-0 rounded-lg bg-emerald-600 px-4 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-50">{reminderBusy ? 'Đang kiểm tra…' : 'Bắt đầu nhắc nợ'}</button>}
        </div>
      ) : (
        <p className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-3 text-sm text-slate-700"><BellRing size={16} className="text-emerald-700" />Nhắc nợ đã bắt đầu từ <strong className="tabular-nums text-slate-900">{formatDay(policy.remindersStartDate)}</strong>.</p>
      )
  )

  return frame(
    <div className="debt-policy mx-auto flex w-full max-w-[960px] flex-col gap-4">
      <div className={popup ? 'bg-white' : 'overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm'}>
        {!popup && header}
        <div className={popup ? '' : 'px-5'}>
          {policy.isDefault && <p className="pt-4 text-xs text-slate-500">Đang dùng chính sách mặc định. Lưu để áp dụng cấu hình cho cửa hàng.</p>}
          {!canManage && <p className="flex items-center gap-2 pt-4 text-xs text-slate-500"><Lock size={14} />Chỉ Chủ cửa hàng được sửa chính sách này.</p>}
          <div role="tablist" aria-label="Nhóm chính sách công nợ" className="flex gap-1 overflow-x-auto border-b border-slate-200 py-3">
            {policyTabs.map((tab, index) => <button key={tab.id} id={`policy-tab-${tab.id}`} type="button" role="tab" aria-selected={activeTab === tab.id} aria-controls={`policy-panel-${tab.id}`} tabIndex={activeTab === tab.id ? 0 : -1}
              onClick={() => setActiveTab(tab.id)} onKeyDown={event => {
                const next = event.key === 'ArrowRight' ? (index + 1) % policyTabs.length : event.key === 'ArrowLeft' ? (index + policyTabs.length - 1) % policyTabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? policyTabs.length - 1 : null
                if (next === null) return
                event.preventDefault()
                setActiveTab(policyTabs[next].id)
                document.getElementById(`policy-tab-${policyTabs[next].id}`)?.focus()
              }} className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${activeTab === tab.id ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600 hover:bg-slate-50'}`}>{tab.label}</button>)}
          </div>
          <div id="policy-panel-payment" role="tabpanel" aria-labelledby="policy-tab-payment" hidden={activeTab !== 'payment'} className="space-y-4 py-4">
            <p className="text-sm text-slate-600">Áp dụng cho đơn mới. Khoản nợ đang có giữ mức lãi cũ.</p>
            <section className="debt-policy-block">
              <h3>Trả cuối tháng</h3>
              {field('cutoffDay', 'Ngày chốt cuối tháng', 'Nhận hàng sau ngày chốt thì trả cuối tháng sau. Không tính lãi trong kỳ.', 'ngày')}
              {!errors.cutoffDay && <p>Ví dụ năm 2027, nhận hàng ngày {values.cutoffDay}/01 thì trả 31/01. Nhận ngày {Number(values.cutoffDay) === 31 ? '01/02' : `${Number(values.cutoffDay) + 1}/01`} thì trả 28/02.</p>}
            </section>
            <section className="debt-policy-block">
              <h3>Trả góp</h3>
              <fieldset id="policy-allowedMonths" tabIndex={-1} disabled={!canManage || saving} aria-describedby="policy-allowedMonths-hint">
                <legend className="text-xs font-medium text-slate-600">Kỳ hạn trả góp</legend>
                <div className="flex flex-wrap gap-3 py-2">{[...new Set([2, 3, 6, 9, 12, ...values.allowedMonths.split(',').filter(Boolean).map(Number)])].sort((a, b) => a - b).map(n => {
                  const selected = values.allowedMonths.split(',').filter(Boolean).map(Number)
                  return <label key={n} className="text-sm"><input type="checkbox" checked={selected.includes(n)}
                    onChange={e => set('allowedMonths', (e.target.checked ? [...selected, n] : selected.filter(x => x !== n)).sort((a, b) => a - b).join(','))} /> {n} tháng</label>
                })}</div>
                <p id="policy-allowedMonths-hint" className={`text-xs ${touched && errors.allowedMonths ? 'text-rose-600' : 'text-slate-500'}`}>{touched && errors.allowedMonths ? errors.allowedMonths : 'Chọn các kỳ hạn cửa hàng cho phép.'}</p>
              </fieldset>
              {field('minimumPrincipal', 'Gốc tối thiểu mỗi kỳ', 'Áp dụng khi chia trả góp.', 'đ')}
              <p>{sharedInterest} {!errors.minimumPrincipal && !errors.allowedMonths && months > 0 && <>Ví dụ, chia đều {formatVnd(months * Number(values.minimumPrincipal))} trong {months} tháng thì mỗi tháng trả {formatVnd(Number(values.minimumPrincipal))} tiền gốc cộng lãi nếu có.</>}</p>
            </section>
            <section className="debt-policy-block">
              <h3>Trả cuối vụ</h3>
              {field('defaultGraceDays', 'Ân hạn sau thu hoạch', 'Áp dụng mặc định cho vụ mới khi trả cuối vụ.', 'ngày')}
              <p>{sharedInterest} {!errors.defaultGraceDays && <>Ví dụ, thu hoạch 01/03/2027 thì hạn trả sau ân hạn là {exampleDue.toLocaleDateString('vi-VN', { timeZone: 'UTC' })} nếu không vượt kỳ hạn tối đa.</>}</p>
            </section>
            <section className="debt-policy-block">
              <h3>Chính sách chung</h3>
              {field('defaultFreeMonths', 'Số tháng miễn lãi', 'Dùng chung cho trả góp và cuối vụ nếu hạng không đặt riêng.', 'tháng')}
              {field('monthlyInterestRate', 'Lãi trong kỳ mỗi tháng', 'Trả góp và cuối vụ sau thời gian miễn lãi.', '%')}
              {field('overdueMonthlyRate', 'Lãi quá hạn mỗi tháng', 'Tính theo số ngày trễ trên phần gốc trễ.', '%')}
              {field('maxCreditTermDays', 'Kỳ hạn mua chịu tối đa', 'Để trống nếu không giới hạn kỳ hạn.', 'ngày', 'Không giới hạn')}
            </section>
          </div>
          <div id="policy-panel-reminders" role="tabpanel" aria-labelledby="policy-tab-reminders" hidden={activeTab !== 'reminders'} className="space-y-4 py-4">
            {reminderStatus}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {field('remindBefore', 'Nhắc trước hạn', 'Trước ngày đến hạn.', 'ngày')}
              {field('overdueCreditBlockDays', 'Chặn mua chịu khi quá hạn trên', 'Khách vẫn mua trả ngay được; chủ cửa hàng có thể duyệt ngoại lệ từng đơn. 0 = chặn từ ngày đầu quá hạn.', 'ngày')}
            </div>
            <p className="rounded-lg bg-emerald-50 p-3 text-sm text-slate-700">Nhắc trước hạn {values.remindBefore || '—'} ngày; {Number(values.overdueCreditBlockDays) === 0 ? 'chặn mua chịu từ ngày đầu quá hạn' : `quá hạn trên ${values.overdueCreditBlockDays || '—'} ngày thì chặn mua chịu`}.</p>
            {Number(values.remindAfterFirst) > Number(values.overdueCreditBlockDays) + 1 && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Khách bị chặn mua chịu từ ngày quá hạn thứ {Number(values.overdueCreditBlockDays) + 1}, trước mốc nhắc quá hạn lần 1 (ngày {values.remindAfterFirst}). Hãy kiểm tra các mốc trong Nâng cao.</p>}
            {advanced(<>
              {field('remindAfterFirst', 'Nhắc quá hạn lần 1', 'Tính từ ngày đến hạn.', 'ngày')}
              {field('remindAfterSecond', 'Nhắc quá hạn lần 2', 'Tính từ ngày đến hạn.', 'ngày')}
              {field('creditSuspensionWarningDays', 'Cảnh báo tạm ngừng mua chịu sau', 'Chỉ cảnh báo; chủ cửa hàng quyết định tạm ngừng.', 'ngày', 'Không áp dụng')}
              {field('ownerReviewAfterRollovers', 'Chủ cửa hàng xem lại sau số lần gia hạn cuối vụ', 'Đưa khoản nợ vào mục Cần quyết định khi đạt số lần gia hạn này.', 'lần')}
              {note(`Chuyển chủ cửa hàng xử lý sau ${handlingDays || '—'} ngày quá hạn.`)}
            </>)}
          </div>
          <div id="policy-panel-extensions" role="tabpanel" aria-labelledby="policy-tab-extensions" hidden={activeTab !== 'extensions'} className="space-y-4 py-4">
            <p className="text-sm text-slate-600">Khi chuyển vụ, chọn vụ có hạn trả muộn hơn. Lãi đã phát sinh vẫn phải thu. Kiểm tra lựa chọn tính lãi trong thời gian gia hạn trước khi xác nhận. Mở Nâng cao để điều chỉnh giới hạn theo quyền và hình thức trả nợ.</p>
            <p className="rounded-lg bg-emerald-50 p-3 text-sm text-slate-700">Nợ cuối vụ: nhân viên được gia hạn tối đa {values.staffRolloverLimit || '0'} lần, tổng thời gian gia hạn tối đa {values.maxTotalExtensionDays || '—'} ngày. Trả góp: {values.maxMoves === '' ? 'chưa đặt giới hạn bổ sung về số lần giãn lịch' : `tối đa ${values.maxMoves} lần giãn lịch`}.</p>
            {advanced(<>
              <h3 className="text-sm font-semibold text-slate-900 sm:col-span-2">Gia hạn nợ cuối vụ</h3>
              {field('staffRolloverLimit', 'Số lần nhân viên được gia hạn', 'Vượt số lần này cần chủ cửa hàng xử lý.', 'lần')}
              {field('maxExtensionDaysPerRollover', 'Số ngày gia hạn tối đa mỗi lần', 'Tính từ hạn hiện tại đến hạn của vụ đích.', 'ngày', 'Không giới hạn')}
              {field('maxTotalExtensionDays', 'Tổng thời gian gia hạn tối đa', 'Tính từ hạn gốc của khoản nợ.', 'ngày')}
              {note('Vượt quyền gia hạn cần chủ cửa hàng phê duyệt.')}
              <h3 className="text-sm font-semibold text-slate-900 sm:col-span-2">Giãn lịch trả góp</h3>
              {note('Áp dụng cho đơn mới. Để trống nếu chưa đặt giới hạn bổ sung. Đặt số lần giãn hoặc thời gian giãn bằng 0 để không cho giãn lịch.')}
              {field('maxMoves', 'Số lần giãn lịch tối đa', 'Tổng số lần điều chỉnh lịch trả góp.', 'lần', 'Chưa đặt')}
              {field('maxAddedMonths', 'Tổng thời gian giãn tối đa', 'Cộng tất cả lần giãn.', 'tháng', 'Chưa đặt')}
              {field('maxTotalMonths', 'Tổng thời hạn trả góp', 'Bao gồm cả thời gian giãn; không nhỏ hơn kỳ hạn dài nhất đã chọn.', 'tháng', 'Chưa đặt')}
            </>)}
          </div>
          <div id="policy-panel-limits" role="tabpanel" aria-labelledby="policy-tab-limits" hidden={activeTab !== 'limits'} className="space-y-4 py-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {has('CUSTOMER_GROUPS.READ') && <Link className="text-sm font-medium text-emerald-800 underline" to="/agent/credit-config?tab=GROUPS">Xem nhóm khách hàng và hạng áp dụng</Link>}
              {has('CREDIT_TIERS.READ') && <Link className="text-sm font-medium text-emerald-800 underline" to="/agent/credit-config?tab=TIERS">Xem hạn mức mặc định theo hạng</Link>}
              {note('Hạn mức được cấp theo hồ sơ khách hàng. Cảnh báo từ 90% hạn mức. Số đã dùng gồm nợ gốc và phần đang giữ cho đơn mua chịu, không gồm lãi.')}
              {note(`Khách bị khóa mua chịu không được dùng phần hạn mức còn lại. Quá hạn trên ${values.overdueCreditBlockDays || '0'} ngày thì chặn mua chịu. Chỉ bán vượt hạn mức khi có phê duyệt phù hợp.`)}
              {field('onTimeSeasonsForLimitRaise', 'Số vụ trả đúng hạn để đề xuất tăng hạn mức', 'Hệ thống đề xuất khi đạt số vụ liên tiếp này.', 'vụ')}
            </div>
            <p className="rounded-lg bg-emerald-50 p-3 text-sm text-slate-700">Đề xuất tăng hạn mức sau {values.onTimeSeasonsForLimitRaise || '—'} vụ liên tiếp trả đúng hạn. Chủ cửa hàng phê duyệt điều chỉnh hạn mức.</p>
          </div>
          {has('AUDIT.READ') && <DebtPolicyHistory revision={policy.version} />}
        </div>
      </div>
      {!popup && saveBar && <div className="sticky bottom-0 z-10 shadow-lg">{saveBar}</div>}

      {blocker.state === 'blocked' && <ConfirmModal open title="Bỏ thay đổi chưa lưu?" message="Cấu hình đang chỉnh sẽ mất nếu bạn rời màn hình." confirmLabel="Bỏ thay đổi" busy={saving}
        onClose={() => blocker.reset()} onConfirm={() => { apply(policy); blocker.proceed() }} />}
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
