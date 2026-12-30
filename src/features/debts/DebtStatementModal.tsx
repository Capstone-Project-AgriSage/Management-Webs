import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { debtApi, type DebtStatement } from '@/api/debtApi'
import DateInput from '@/components/ui/DateInput'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import { describeApiError } from '@/utils/apiError'
import { PAYMENT_METHOD_LABEL, label } from '@/utils/creditLabels'
import { todayIsoVn, vnDate, vnDateTime } from '@/utils/date'
import { formatVnd } from '@/utils/money'
import './cashReceipt.css'

const MAX_DAYS = 366
const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000
/** First day of the month `back` months before the month of `iso`. */
function monthStart(iso: string, back = 0): string {
  const [year, month] = iso.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1 - back, 1)).toISOString().slice(0, 10)
}

export function statementLineText(line: DebtStatement['lines'][number]): string {
  switch (line.kind) {
    case 'PURCHASE': return `Mua nợ${line.reference ? ` đơn ${line.reference}` : ''}${line.detail ? `, trả ${line.detail} kỳ` : ''}`
    case 'MANUAL_DEBT': return `Ghi nợ thủ công ${line.reference ?? ''}${line.detail ? `: ${line.detail}` : ''}`
    case 'INTEREST': return `Lãi trong hạn tháng ${line.detail}`
    case 'OVERDUE_INTEREST': return `Lãi trả trễ tháng ${line.detail}`
    case 'PAYMENT': return `Trả nợ, phiếu ${line.reference} (${label(PAYMENT_METHOD_LABEL, line.detail)})`
    case 'RETURN': return `Trả hàng ${line.reference ?? ''}${line.detail ? ` của đơn ${line.detail}` : ''}`
    default: return `Cửa hàng giảm nợ ${line.reference ?? ''}${line.detail ? `: ${line.detail}` : ''}`
  }
}

function StatementDocument({ data }: { data: DebtStatement }) {
  const cell = 'border border-slate-300 px-2 py-1.5'
  const money = `${cell} text-right tabular-nums whitespace-nowrap`
  return <article className="cash-receipt-document debt-statement-document space-y-4 text-[13px] text-slate-900">
    <div><p className="font-semibold">{data.store.name}</p><p>{data.store.address}{data.store.phoneNumber && ` · ĐT ${data.store.phoneNumber}`}</p></div>
    <div className="text-center"><h3 className="text-lg font-bold">BẢNG ĐỐI CHIẾU CÔNG NỢ</h3><p>Từ ngày {vnDate(data.fromDate)} đến ngày {vnDate(data.toDate)}</p></div>
    <div><p>Khách hàng: <strong>{data.customer.name}</strong>{data.customer.phoneNumber && ` · ĐT ${data.customer.phoneNumber}`}</p>{data.customer.address && <p>Địa chỉ: {data.customer.address}</p>}</div>
    <div className="overflow-x-auto"><table className="w-full border-collapse text-left">
      <thead><tr className="bg-slate-50"><th className={cell}>Ngày</th><th className={cell}>Nội dung</th><th className={`${cell} text-right`}>Tăng nợ</th><th className={`${cell} text-right`}>Giảm nợ</th><th className={`${cell} text-right`}>Còn nợ</th></tr></thead>
      <tbody>
        <tr className="font-semibold"><td className={cell}>{vnDate(data.fromDate)}</td><td className={cell} colSpan={3}>Nợ đầu kỳ</td><td className={money}>{formatVnd(data.opening.total)}</td></tr>
        {data.lines.map((line, index) => <tr key={index}><td className={`${cell} whitespace-nowrap`}>{vnDate(line.date)}</td><td className={cell}>{statementLineText(line)}</td><td className={money}>{line.increase > 0 ? formatVnd(line.increase) : ''}</td><td className={money}>{line.decrease > 0 ? formatVnd(line.decrease) : ''}</td><td className={money}>{formatVnd(line.balance)}</td></tr>)}
        {data.lines.length === 0 && <tr><td className={`${cell} text-center text-slate-500`} colSpan={5}>Không có phát sinh trong kỳ.</td></tr>}
        <tr className="font-semibold"><td className={cell}>{vnDate(data.toDate)}</td><td className={cell}>Nợ cuối kỳ</td><td className={money}>{formatVnd(data.totals.purchases + data.totals.interest + data.totals.overdueInterest)}</td><td className={money}>{formatVnd(data.totals.payments + data.totals.returns + data.totals.reductions)}</td><td className={money}>{formatVnd(data.closing.total)}</td></tr>
      </tbody>
    </table></div>
    <p>Nợ cuối kỳ gồm: tiền gốc <strong>{formatVnd(data.closing.principal)}</strong>, lãi trong hạn <strong>{formatVnd(data.closing.interest)}</strong>, lãi trả trễ <strong>{formatVnd(data.closing.overdueInterest)}</strong>.{data.overdueAmount > 0 && <> Trong đó đã quá hạn <strong>{formatVnd(data.overdueAmount)}</strong>.</>}</p>
    {data.openEntries.length > 0 && <div className="overflow-x-auto"><p className="mb-1 font-semibold">Các khoản còn nợ đến ngày {vnDate(data.toDate)}</p><table className="w-full border-collapse text-left">
      <thead><tr className="bg-slate-50"><th className={cell}>Khoản nợ</th><th className={cell}>Hạn trả</th><th className={`${cell} text-right`}>Tiền gốc</th><th className={`${cell} text-right`}>Tiền lãi</th><th className={`${cell} text-right`}>Còn nợ</th></tr></thead>
      <tbody>{data.openEntries.map(entry => <tr key={entry.debtEntryId}><td className={cell}>{entry.entryNumber}{entry.orderNumber && ` (đơn ${entry.orderNumber})`}</td><td className={cell}>{vnDate(entry.dueDate)}{entry.overdueDays > 0 && `, trễ ${entry.overdueDays} ngày`}</td><td className={money}>{formatVnd(entry.principal)}</td><td className={money}>{formatVnd(entry.interest + entry.overdueInterest)}</td><td className={money}>{formatVnd(entry.total)}</td></tr>)}</tbody>
    </table></div>}
    <p>Hai bên đã đối chiếu và xác nhận số nợ đến hết ngày {vnDate(data.toDate)} là <strong>{formatVnd(data.closing.total)}</strong>.</p>
    <div className="debt-statement-signatures flex justify-around pt-4 pb-16 text-center"><p>Khách hàng<br /><span className="text-xs">(Ký, ghi rõ họ tên)</span></p><p>Đại diện cửa hàng<br /><span className="text-xs">(Ký, ghi rõ họ tên)</span></p></div>
    <p className="text-xs text-slate-500">Lập lúc {vnDateTime(data.generatedAt)}</p>
  </article>
}

/** Debt statement of one customer for a period, to print and sign. Read only. */
export default function DebtStatementModal({ farmerProfileId, onClose }: { farmerProfileId: string; onClose: () => void }) {
  const today = todayIsoVn()
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [data, setData] = useState<DebtStatement | null>(null)
  const [error, setError] = useState('')
  const problem = !from || !to ? 'Chọn đủ từ ngày và đến ngày.' : from > to ? 'Từ ngày không được sau đến ngày.'
    : dayNumber(to) - dayNumber(from) + 1 > MAX_DAYS ? 'Mỗi bảng đối chiếu dài tối đa 366 ngày.' : ''
  useEffect(() => {
    setData(null); setError('')
    if (problem) return
    const controller = new AbortController()
    debtApi.getStatement(farmerProfileId, from, to, controller.signal).then(result => { if (!controller.signal.aborted) setData(result) })
      .catch(err => { if (!controller.signal.aborted) setError(describeApiError(err, 'Không lập được bảng đối chiếu công nợ')) })
    return () => controller.abort()
  }, [farmerProfileId, from, to, problem])
  const lastMonthEnd = new Date(Date.parse(`${monthStart(today)}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
  const presets: [string, string, string][] = [['Tháng này', monthStart(today), today], ['Tháng trước', monthStart(today, 1), lastMonthEnd], ['6 tháng gần đây', monthStart(today, 5), today]]
  const field = 'h-10 w-full rounded-lg border border-slate-200 px-3 text-sm'
  return <>
    <DetailModal open onClose={onClose} widthClassName="max-w-4xl">
      <ModalLayout header={<h2 className="text-lg font-semibold text-slate-900">Đối chiếu công nợ</h2>} bodyClassName="space-y-4" footer={<div className="flex flex-wrap justify-end gap-3">
        <button type="button" onClick={onClose} className="min-h-[42px] rounded-[10px] border border-slate-200 px-4 text-sm">Đóng</button>
        <button type="button" disabled={!data} onClick={() => window.print()} className="min-h-[42px] rounded-[10px] bg-primary-dark px-4 text-sm font-semibold text-white disabled:opacity-50">In bảng đối chiếu</button>
      </div>}>
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-40 space-y-1 text-[13px] font-medium text-slate-700" htmlFor="statement-from">Từ ngày<DateInput id="statement-from" value={from} max={today} onChange={event => setFrom(event.target.value)} className={field} /></label>
          <label className="w-40 space-y-1 text-[13px] font-medium text-slate-700" htmlFor="statement-to">Đến ngày<DateInput id="statement-to" value={to} max={today} onChange={event => setTo(event.target.value)} className={field} /></label>
          <div className="flex flex-wrap gap-2">{presets.map(([text, start, end]) => <button key={text} type="button" aria-pressed={from === start && to === end} onClick={() => { setFrom(start); setTo(end) }} className={`h-10 rounded-lg border px-3 text-sm ${from === start && to === end ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-800' : 'border-slate-200 bg-white'}`}>{text}</button>)}</div>
        </div>
        {problem || error ? <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{problem || error}</p>
          : data ? <StatementDocument data={data} /> : <p role="status" className="py-8 text-center text-sm text-slate-500">Đang lập bảng đối chiếu...</p>}
      </ModalLayout>
    </DetailModal>
    {data && createPortal(<div className="cash-receipt-print"><StatementDocument data={data} /></div>, window.document.body)}
  </>
}
