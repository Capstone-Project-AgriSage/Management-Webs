import { useEffect, useState } from 'react'
import { creditPlansApi, type CreditPlanOption, type CreditPlanQuote, type CreditPlanType } from '@/api/creditPlansApi'
import { describeApiError } from '@/utils/apiError'
import { formatDay } from '@/utils/creditLabels'
import { formatRate, planLabel } from '@/utils/creditPlans'
import { formatVnd } from '@/utils/money'
import { useAuth } from '@/context/AuthContext'
import type { DraftPlan } from './orderDraft'

const PLANS: CreditPlanType[] = ['END_OF_MONTH', 'INSTALLMENTS', 'SEASON_END']
const TITLE: Record<CreditPlanType, string> = { END_OF_MONTH: 'Trả cuối tháng', INSTALLMENTS: 'Trả góp hằng tháng', SEASON_END: 'Trả cuối vụ' }
const interestText = (o: CreditPlanOption) => (o.totalInterest > 0 ? `lãi ${formatVnd(o.totalInterest)}` : 'không lãi')

/** The ways to pay a counter credit sale: the staff reads the dates and terms to the customer and ticks for them. */
export default function CreditPlanPicker({ farmerProfileId, amount, value, onChange, version = 0, error, overdueReason = '', onOverdueReasonChange }: {
  farmerProfileId: string
  amount: number
  value: DraftPlan | null
  onChange: (value: DraftPlan | null) => void
  /** Changes when the server refused the terms shown: a new quote is loaded. */
  version?: number
  error?: string
  /** The owner's reason to sell on credit despite overdue debt (only the owner sees the field). */
  overdueReason?: string
  onOverdueReasonChange?: (reason: string) => void
}) {
  const { currentRole } = useAuth()
  const isOwner = currentRole === 'agent' || currentRole === 'admin'
  const [loaded, setLoaded] = useState<{ key: string; quote?: CreditPlanQuote; failed?: string } | null>(null)
  const [retry, setRetry] = useState(0)
  const key = `${farmerProfileId}:${amount}:${version}:${retry}`
  useEffect(() => {
    if (amount <= 0) return
    let alive = true
    const timer = setTimeout(() => {
      creditPlansApi.quote(farmerProfileId, amount)
        .then((quote) => alive && setLoaded({ key, quote }))
        .catch((e) => alive && setLoaded({ key, failed: describeApiError(e) }))
    }, 300)
    return () => { alive = false; clearTimeout(timer) }
  }, [farmerProfileId, amount, key])

  const current = loaded?.key === key ? loaded : null
  const quote = current?.quote
  // A choice made for another customer, total or set of terms is not this sale's choice.
  const mine = quote && value && value.farmerProfileId === farmerProfileId && value.amount === amount && value.termsKey === quote.termsKey ? value
    : quote?.plans.some((o) => o.available && o.plan === 'SEASON_END')
      ? { plan: 'SEASON_END' as const, installments: undefined, termsAccepted: false, termsKey: quote.termsKey, farmerProfileId, amount }
      : null
  const chosen = mine && quote?.plans.find((o) => o.available && o.plan === mine.plan && o.installments === (mine.installments ?? 1))

  if (amount <= 0) return null
  if (current?.failed) return <p role="alert" className="text-xs text-rose-600">Chưa tải được các cách trả: {current.failed} <button type="button" className="underline" onClick={() => setRetry((n) => n + 1)}>Tải lại</button></p>
  if (!quote) return <p role="status" className="text-xs text-on-surface-variant">Đang tải các cách trả…</p>
  const overdue = !quote.eligible && quote.reasonCode === 'OVERDUE_DEBT'
  const overLimit = quote.overdueCreditBlockDays ? `. Có khoản trễ hơn ${quote.overdueCreditBlockDays} ngày` : ''
  if (!quote.eligible && !(overdue && isOwner)) {
    return <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
      {overdue ? `Khách còn ${formatVnd(quote.overdueAmount)} nợ quá hạn${overLimit}. Thu khoản vượt ngưỡng hoặc nhờ chủ cửa hàng duyệt cho mua chịu đơn này.`
        : `Chưa bán chịu được cho đơn này (còn mua được ${formatVnd(quote.availableCredit)}).`}
    </p>
  }
  // The owner may let this one order through, with a reason that is kept on the order.
  const exception = overdue && (
    <div className="space-y-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="alert">
      <p>Khách còn <strong>{formatVnd(quote.overdueAmount)}</strong> nợ quá hạn{overLimit}. Chủ cửa hàng có thể cho mua chịu riêng đơn này.</p>
      <label className="block font-medium" htmlFor="overdue-reason">Lý do cho mua chịu (bắt buộc)</label>
      <textarea id="overdue-reason" rows={2} maxLength={1000} value={overdueReason} onChange={(e) => onOverdueReasonChange?.(e.target.value)}
        className="w-full rounded-md border border-amber-300 bg-white px-2 py-1 text-sm text-slate-900" placeholder="VD: khách hẹn trả phần quá hạn khi bán lúa tuần sau" />
    </div>
  )
  if (overdue && !overdueReason.trim()) return <div className="space-y-2">{exception}</div>

  const pick = (o: CreditPlanOption) => onChange({
    plan: o.plan, installments: o.plan === 'INSTALLMENTS' ? o.installments : undefined,
    termsAccepted: false, termsKey: quote.termsKey, farmerProfileId, amount,
  })
  const summary = (plan: CreditPlanType, options: CreditPlanOption[]) => {
    if (!options.length) return plan === 'SEASON_END' ? 'Chưa có vụ đang nhận đơn.' : `Đơn từ ${formatVnd(quote.minInstallmentPrincipal * Math.min(...quote.plans.filter(o => o.plan === 'INSTALLMENTS').map(o => o.installments)))} mới trả góp được.`
    if (plan === 'INSTALLMENTS') return 'Mỗi tháng trả một kỳ.'
    const [o] = options
    if (plan === 'SEASON_END') return `Trả dần tuỳ ý, hạn chót ${formatDay(o.payments[0]?.dueDate)}${o.season ? ` (${o.season.name})` : ''}; trả đủ vào hạn chót thì ${interestText(o)}.`
    return `Một lần ngày ${formatDay(o.payments[0]?.dueDate)}, ${interestText(o)}.`
  }

  return (
    <div className="space-y-2" data-testid="credit-plans">
      {exception}
      <div className="text-xs font-bold uppercase tracking-wide text-on-surface-variant">Cách trả</div>
      <div className="space-y-1.5" role="radiogroup" aria-label="Cách trả">
        {PLANS.map((plan) => {
          const options = quote.plans.filter((o) => o.plan === plan && o.available)
          const checked = chosen?.plan === plan
          return (
            <div key={plan} className={`rounded-lg border px-3 py-2 text-sm ${checked ? 'border-primary bg-primary/5' : 'border-outline-variant'} ${options.length ? '' : 'opacity-60'}`}>
              <label className={`flex items-start gap-2 ${options.length ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                <input type="radio" name="credit-plan" className="mt-1 accent-emerald-600" checked={checked} disabled={!options.length} onChange={() => pick(options[0])} />
                <span><span className="font-semibold">{TITLE[plan]}</span><span className="block text-xs text-on-surface-variant">{summary(plan, options)}</span></span>
              </label>
              {checked && plan === 'INSTALLMENTS' && (
                <div className="mt-2 flex flex-wrap gap-1.5 pl-6" role="group" aria-label="Số kỳ trả góp">
                  {options.map((o) => (
                    <button key={o.installments} type="button" aria-pressed={chosen === o} onClick={() => pick(o)}
                      className={`rounded-full border px-3 py-1.5 text-xs ${chosen === o ? 'border-primary bg-primary text-on-primary' : 'border-outline-variant'}`}>
                      {o.installments} kỳ, {interestText(o)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {chosen && mine && (
        <>
          <table className="agrisage-flat-table w-full text-xs tabular-nums">
            <caption className="sr-only">Lịch trả dự kiến</caption>
            <thead><tr className="border-b border-outline-variant text-on-surface-variant">
              <th scope="col" className="py-1.5 text-left font-medium">Hạn trả</th>
              <th scope="col" className="py-1.5 text-right font-medium">Tiền hàng</th>
              <th scope="col" className="py-1.5 text-right font-medium">Lãi</th>
              <th scope="col" className="py-1.5 text-right font-medium">Phải trả</th>
            </tr></thead>
            <tbody>{chosen.payments.map((p) => (
              <tr key={p.number} className="border-b border-outline-variant/60">
                <th scope="row" className="py-1.5 text-left font-normal">{chosen.payments.length > 1 && `Kỳ ${p.number}: `}{formatDay(p.dueDate)}</th>
                <td className="text-right">{formatVnd(p.principal)}</td>
                <td className="text-right">{formatVnd(p.interest)}</td>
                <td className="text-right font-semibold">{formatVnd(p.total)}</td>
              </tr>
            ))}</tbody>
            {chosen.payments.length > 1 && <tfoot><tr className="font-semibold">
              <th scope="row" className="py-1.5 text-left">Cộng</th>
              <td className="text-right">{formatVnd(chosen.totalAmount - chosen.totalInterest)}</td>
              <td className="text-right">{formatVnd(chosen.totalInterest)}</td>
              <td className="text-right">{formatVnd(chosen.totalAmount)}</td>
            </tr></tfoot>}
          </table>
          <ul className="list-disc space-y-1 pl-4 text-xs text-on-surface-variant">
            <li>Lịch tính như khách nhận hàng hôm nay; ngày thật tính từ ngày nhận hàng.</li>
            {chosen.plan === 'END_OF_MONTH'
              ? <li>Trả đúng hạn thì không mất lãi.</li>
              : <li>{quote.interestFreeMonths === 0 ? 'Tính lãi từ tháng đầu với mức' : `Miễn lãi ${quote.interestFreeMonths} tháng đầu, sau đó lãi`} {formatRate(quote.monthlyInterestRate)} một tháng trên tiền hàng còn nợ. Lãi tính theo tháng: tháng nào đã bắt đầu thì tính trọn tháng đó. Trả sớm thì không mất lãi các tháng chưa tới.</li>}
            {chosen.plan === 'SEASON_END' && <li>Trả dần lúc nào cũng được, mỗi lần bao nhiêu cũng được; hạn chót là ngày trên. Trả bớt sớm thì các tháng sau ít lãi hơn.</li>}
            <li>Trả trễ thì phần trễ chịu lãi {formatRate(quote.overdueMonthlyRate)} một tháng theo số ngày trễ{quote.overdueCreditBlockDays ? `; trễ quá ${quote.overdueCreditBlockDays} ngày thì chưa mua chịu tiếp được` : ', và chưa mua chịu tiếp được'}.</li>
            <li>Trả lại hàng chỉ giảm tiền hàng; lãi đã tính trước đó không hoàn lại.</li>
            <li>Đơn mua chịu chỉ giao một lần; phần không nhận sẽ hủy.</li>
          </ul>
          <label className="flex items-start gap-2 rounded-lg border border-outline-variant px-3 py-2 text-sm cursor-pointer">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-600" checked={mine.termsAccepted} onChange={(e) => onChange({ ...mine, termsAccepted: e.target.checked })} />
            <span>Đã đọc lịch trả ({planLabel(chosen.plan, chosen.installments).toLowerCase()}) và điều khoản cho khách, khách đồng ý.</span>
          </label>
        </>
      )}
      {error && !mine?.termsAccepted && <p role="alert" className="text-xs text-rose-600">{error}</p>}
    </div>
  )
}
