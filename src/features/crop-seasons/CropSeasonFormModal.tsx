import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react'
import { debtPolicyApi } from '@/api/debtPolicyApi'
import DateInput from '@/components/ui/DateInput'
import Modal from '@/components/ui/Modal'
import ModalLayout from '@/components/ui/ModalLayout'
import type { CropSeason, CropSeasonCreateRequest, CropSeasonUpdateRequest } from '@/api/cropSeasonsApi'
import ExtensionReview from '@/features/debts/ExtensionReview'
import { cropSeasonsApi } from '@/api/cropSeasonsApi'
import type { DebtExtensionQuote, DebtReasonCode } from '@/api/debtApi'
import { DEBT_REASON_CODE_LABEL, DEBT_REASON_CODES, formatDay } from '@/utils/creditLabels'
import { DEFAULT_GRACE_DAYS, addDays, seasonDueDate, validateSeasonDates, type SeasonDates } from './seasonRules'

export type SeasonFormResult =
  | { mode: 'create'; body: CropSeasonCreateRequest }
  | { mode: 'edit'; body: CropSeasonUpdateRequest }

interface Props {
  open: boolean
  /** null creates a season. */
  season: CropSeason | null
  /** Where a new season's order window opens (the latest season's harvest start); null when there is no season yet. */
  suggestedStart: string | null
  /** The season after this one, if any: moving this season's harvest start moves that season's order window. */
  nextSeason: CropSeason | null
  saving: boolean
  onClose: () => void
  onSubmit: (result: SeasonFormResult) => void
}

type Values = SeasonDates & { code: string; name: string; startsOn: string; endsOn: string; region: string; applyNewDueDate: boolean; reason: string; reasonCode: DebtReasonCode | '' }

const input =
  'w-full h-10 px-3 rounded-lg border text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:bg-slate-50 disabled:text-slate-500'

const initialValues = (season: CropSeason | null, suggestedStart: string | null): Values =>
  season
    ? {
        code: season.code,
        name: season.name,
        startsOn: season.startsOn ?? season.orderWindowStart,
        endsOn: season.endsOn ?? season.harvestEnd,
        region: season.region ?? '',
        orderWindowStart: season.orderWindowStart.slice(0, 10),
        harvestStart: season.harvestStart.slice(0, 10),
        harvestEnd: season.harvestEnd.slice(0, 10),
        graceDays: String(season.graceDays),
        applyNewDueDate: false,
        reason: '',
        reasonCode: '',
      }
    : { code: '', name: '', startsOn: '', endsOn: '', region: '', orderWindowStart: suggestedStart ?? '', harvestStart: '', harvestEnd: '', graceDays: String(DEFAULT_GRACE_DAYS), applyNewDueDate: false, reason: '', reasonCode: '' }

export default function CropSeasonFormModal({ open, season, suggestedStart, nextSeason, saving, onClose, onSubmit }: Props) {
  const [values, setValues] = useState<Values>(() => initialValues(season, suggestedStart))
  const [policy, setPolicy] = useState('')
  const [review, setReview] = useState<DebtExtensionQuote>()
  const [reviewFailed, setReviewFailed] = useState(false)
  const [touched, setTouched] = useState(false)
  // Only the very first season has a typed-in order window; every later one follows the previous harvest start.
  const windowLocked = !!season || suggestedStart !== null

  useEffect(() => {
    if (!open) return
    setValues(initialValues(season, suggestedStart))
    setPolicy('')
    setReview(undefined)
    setTouched(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open || season) return
    let cancelled = false
    debtPolicyApi.get().then(policy => {
      if (!cancelled) setValues(current => current.graceDays === String(DEFAULT_GRACE_DAYS)
        ? { ...current, graceDays: String(policy.defaultGraceDays) } : current)
    }).catch(() => { /* Keep the documented default when the policy is unavailable. */ })
    return () => { cancelled = true }
  }, [open, season])

  const dueDate = seasonDueDate(values.harvestEnd, Number(values.graceDays))
  const previousDue = season ? season.paymentDueDate.slice(0, 10) : null
  const datesChanged = !!season && (values.harvestEnd !== season.harvestEnd.slice(0, 10) || Number(values.graceDays) !== season.graceDays)
  const dueMovesLater = !!season && !!dueDate && !!previousDue && dueDate > previousDue
  const collectingCount = season?.collecting.openEntryCount ?? 0
  const offerExtension = dueMovesLater && collectingCount > 0
  useEffect(() => {
    if (!open || !season || !offerExtension || !values.applyNewDueDate || !dueDate || !policy) return
    let active = true
    cropSeasonsApi.previewExtension(season.id, dueDate, policy === 'charge')
      .then(quote => { if (active) setReview(quote) })
      .catch(() => { if (active) setReviewFailed(true) })
    return () => { active = false }
  }, [season, open, dueDate, offerExtension, values.applyNewDueDate, policy])
  const harvestStartMoved = !!season && !!nextSeason && values.harvestStart !== season.harvestStart.slice(0, 10)

  const errors = useMemo(() => {
    const found: Partial<Record<keyof Values, string>> = validateSeasonDates(values)
    if (!values.startsOn) found.startsOn = 'Chọn ngày bắt đầu mùa vụ.'
    if (!values.endsOn) found.endsOn = 'Chọn ngày kết thúc mùa vụ.'
    if (values.startsOn && values.harvestStart && values.startsOn > values.harvestStart) found.harvestStart = 'Thu hoạch phải nằm trong thời gian mùa vụ.'
    if (values.endsOn && values.harvestEnd && values.endsOn < values.harvestEnd) found.endsOn = 'Mùa vụ phải kết thúc vào hoặc sau ngày kết thúc thu hoạch.'
    if (values.startsOn && values.endsOn && values.endsOn < values.startsOn) found.endsOn = 'Ngày kết thúc phải từ ngày bắt đầu mùa vụ.'
    if (!values.name.trim()) found.name = 'Nhập tên vụ.'
    if (offerExtension && values.applyNewDueDate && !values.reasonCode) found.reasonCode = 'Chọn mã lý do.'
    if (offerExtension && values.applyNewDueDate && !values.reason.trim()) found.reason = 'Nhập lý do áp hạn mới.'
    return found
  }, [values, offerExtension])

  const set = (key: keyof Values, value: string | boolean) => {
    if (['applyNewDueDate', 'harvestEnd', 'graceDays'].includes(key)) {
      setReview(undefined)
      setReviewFailed(false)
      if (key === 'applyNewDueDate') setPolicy('')
    }
    setValues((prev) => ({ ...prev, [key]: value }))
  }

  const submit = () => {
    setTouched(true)
    if (Object.keys(errors).length > 0 || saving) return
    const common = {
      name: values.name.trim(),
      startsOn: values.startsOn, endsOn: values.endsOn, region: values.region.trim(),
      harvestStart: values.harvestStart,
      harvestEnd: values.harvestEnd,
      graceDays: Number(values.graceDays),
    }
    if (season) {
      const apply = offerExtension && values.applyNewDueDate
      if (apply && (!review || review.newDueDate !== dueDate)) return
      onSubmit({ mode: 'edit', body: { ...common, version: season.version, ...(apply && values.reasonCode ? { applyNewDueDateToCollectingDebts: true, chargeInterest: policy === 'charge', review, reason: values.reason.trim(), reasonCode: values.reasonCode } : {}) } })
    } else {
      onSubmit({ mode: 'create', body: { ...common, cropType: 'RICE', orderWindowStart: values.orderWindowStart } })
    }
  }

  const field = (key: keyof Values, label: string, control: ReactNode, hint?: string, wide = false) => {
    const error = touched ? errors[key] : undefined
    return (
      <div className={`space-y-1 ${wide ? 'sm:col-span-2' : ''}`}>
        <label htmlFor={`season-${key}`} className="text-sm font-medium text-slate-700">{label}</label>
        {control}
        {error ? <p id={`season-${key}-error`} className="text-xs text-rose-600">{error}</p> : hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
    )
  }

  const textProps = (key: keyof Values, type = 'text') => ({
    id: `season-${key}`,
    type,
    value: String(values[key]),
    onChange: (e: ChangeEvent<HTMLInputElement>) => set(key, e.target.value),
    'aria-invalid': touched && !!errors[key],
    'aria-describedby': touched && errors[key] ? `season-${key}-error` : undefined,
    className: `${input} ${touched && errors[key] ? 'border-rose-300' : 'border-slate-200'}`,
  })

  const dateControl = (key: 'startsOn' | 'endsOn' | 'harvestStart' | 'harvestEnd' | 'orderWindowStart', min?: string, max?: string, disabled = false) => (
    <DateInput id={`season-${key}`} className={input} value={values[key]} min={min} max={max} disabled={disabled}
      onChange={event => set(key, event.target.value)} required />
  )

  return (
    <Modal open={open} onClose={onClose} title={season ? `Sửa vụ ${season.code}` : 'Tạo vụ mùa'} busy={saving}
      description={season ? undefined : 'Thông tin vụ mùa được sử dụng cho quản lý công nợ và lập kế hoạch nhập hàng.'}>
      <form className="flex min-h-0 flex-1 flex-col" noValidate onSubmit={(e) => { e.preventDefault(); submit() }}>
        <ModalLayout
          bodyClassName="grid grid-cols-1 sm:grid-cols-2 gap-5"
          footer={
            <div className="flex flex-wrap items-center justify-end gap-3">
              <button type="button" className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-sm font-medium" onClick={onClose}>Hủy</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium disabled:opacity-50">
                {saving ? 'Đang xử lý...' : season ? 'Lưu' : 'Tạo vụ mùa'}
              </button>
            </div>
          }
        >
          <h3 className="sm:col-span-2 border-b border-slate-200 pb-2 text-sm font-semibold">Thông tin chung</h3>
          {season && field('code', 'Mã vụ', <p className="h-10 flex items-center font-mono text-sm text-slate-700">{season.code}</p>)}
          {field('name', 'Tên vụ *', <input {...textProps('name')} placeholder="VD: Đông Xuân 2026–2027" maxLength={150} />, 'Nông dân thấy tên này khi mua chịu.')}
          <label className="space-y-1 text-sm font-medium text-slate-700">Cây trồng *<input id="season-cropType" className={input} value={season?.cropType === 'RICE' || !season ? 'Lúa' : season.cropType} readOnly /></label>
          {field('region', 'Khu vực áp dụng', <input {...textProps('region')} maxLength={150} placeholder="VD: Đồng bằng sông Cửu Long" />)}
          {field('startsOn', 'Bắt đầu mùa vụ *', dateControl('startsOn'))}
          {field('endsOn', 'Kết thúc mùa vụ *', dateControl('endsOn', values.startsOn))}
          {field('harvestStart', 'Bắt đầu thu hoạch *', dateControl('harvestStart', values.startsOn, values.endsOn))}
          {field('harvestEnd', 'Kết thúc thu hoạch *', dateControl('harvestEnd', values.harvestStart, values.endsOn))}
          <h3 className="sm:col-span-2 border-b border-slate-200 pb-2 text-sm font-semibold">Cấu hình công nợ</h3>
          {field('orderWindowStart', 'Bắt đầu nhận đơn *',
            dateControl('orderWindowStart', undefined, values.harvestStart, windowLocked),
            windowLocked ? 'Tự động lấy theo ngày bắt đầu thu hoạch của vụ trước.' : 'Vụ đầu tiên: chọn ngày bắt đầu nhận đơn. Các vụ sau tự nối tiếp.')}
          {field('graceDays', 'Ân hạn sau thu hoạch (ngày) *', <input {...textProps('graceDays', 'number')} min={0} max={365} inputMode="numeric" />)}

          <div className="sm:col-span-2 rounded-lg border border-emerald-100 bg-emerald-50/60 px-4 py-3" aria-live="polite">
            <p className="text-xs text-slate-600">Hạn trả của vụ</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900 tabular-nums">{dueDate ? formatDay(dueDate) : '—'}</p>
            <p className="text-xs text-slate-500">
              {dueDate
                ? `= kết thúc thu hoạch ${formatDay(values.harvestEnd)} + ${Number(values.graceDays)} ngày ân hạn. Nhắc nợ trước hạn từ ${formatDay(addDays(dueDate, -7))}.`
                : 'Nhập ngày kết thúc thu hoạch và ân hạn để tính hạn trả.'}
            </p>
          </div>

          {harvestStartMoved && nextSeason && (
            <div role="status" className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Đổi ngày bắt đầu thu hoạch sẽ dời ngày bắt đầu nhận đơn của vụ kế tiếp <strong>{nextSeason.name}</strong> sang {formatDay(values.harvestStart)}.
              Đơn chịu xác nhận quanh khoảng ngày này có thể chuyển sang vụ khác.
            </div>
          )}

          {datesChanged && !offerExtension && collectingCount === 0 && season && (
            <p className="sm:col-span-2 text-xs text-slate-500">Vụ này chưa có khoản nợ đang thu, nên đổi ngày chỉ ảnh hưởng các khoản ghi sau.</p>
          )}

          {offerExtension && (
            <div className="sm:col-span-2 space-y-3">
              <label className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={values.applyNewDueDate} onChange={(e) => set('applyNewDueDate', e.target.checked)} />
                <span>
                  Áp hạn trả mới cho các khoản nợ đang thu của vụ này ({collectingCount} khoản).
                  <span className="block text-xs text-amber-800 mt-0.5">Khoản đang khiếu nại giữ hạn cũ và cần Chủ quyết riêng. Không chọn thì các khoản đã ghi giữ hạn cũ.</span>
                </span>
              </label>
              {values.applyNewDueDate && <>
                <label className="block text-sm">Lãi khi gia hạn *
                  <select className={input} value={policy} onChange={e => { setPolicy(e.target.value); setReview(undefined); setReviewFailed(false) }}>
                    <option value="">Chọn cách tính lãi</option>
                    <option value="free">Không tính lãi phần kéo dài</option>
                    <option value="charge">Tiếp tục tính lãi theo thỏa thuận</option>
                  </select>
                </label>
                {review ? <ExtensionReview quote={review} /> : <p role="status" className="text-sm text-amber-700">
                  {!policy ? 'Chọn cách tính lãi để xem dự kiến trước khi lưu.' : reviewFailed ? 'Không tải được dự kiến. Vui lòng chọn lại chính sách.' : 'Đang tính dự kiến…'}
                </p>}
              </>}
              {values.applyNewDueDate && field('reasonCode', 'Mã lý do',
                <select
                  id="season-reasonCode"
                  value={values.reasonCode}
                  onChange={(e) => set('reasonCode', e.target.value)}
                  aria-invalid={touched && !!errors.reasonCode}
                  aria-describedby={touched && errors.reasonCode ? 'season-reasonCode-error' : undefined}
                  className={`${input} ${touched && errors.reasonCode ? 'border-rose-300' : 'border-slate-200'} bg-white`}
                >
                  <option value="">-- Chọn --</option>
                  {DEBT_REASON_CODES.map((code) => <option key={code} value={code}>{DEBT_REASON_CODE_LABEL[code]}</option>)}
                </select>, 'Ghi vào lịch sử của từng khoản được dời hạn.', true)}
              {values.applyNewDueDate && field('reason', 'Lý do áp hạn mới',
                <input {...textProps('reason')} placeholder="VD: Thu hoạch chậm do mưa kéo dài" maxLength={1000} />, undefined, true)}
            </div>
          )}
        </ModalLayout>
      </form>
    </Modal>
  )
}
