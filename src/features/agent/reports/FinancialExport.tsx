import { useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { api, apiBlob, saveBlob, toQuery } from '@/api/client'
import { formatVnd } from '@/utils/money'

type Statement = {
  total: { opening: number; issued: number; paidPrincipal: number; returned: number; adjustments: number
    closing: number; regular: number; late: number; paidInterest: number; waived: number; closingInterest: number }
  projected: number
  beforeDiscount: number
  sales: { totals: { discount: number; returnValue: number; costOfGoods: number } }
  cash: { totals: { receivedAmount: number; refundedAmount: number; netReceivedAmount: number } }
}

type Props = { kind: 'debt' | 'revenue'; fromDate: string; toDate: string; compact?: boolean }

export default function FinancialExport({ kind, fromDate, toDate, compact = false }: Props) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [statement, setStatement] = useState<{ key: string; data: Statement }>()
  const busy = useRef(false)
  const query = toQuery({ fromDate, toDate })
  const path = '/api/reports/financial-statement'
  const debt = kind === 'debt'
  const label = debt ? 'công nợ' : 'doanh thu'
  const data = statement?.key === query ? statement.data : undefined
  const metrics: [string, number][] = !data ? [] : debt ? [
    ['Gốc đầu kỳ', data.total.opening], ['Gốc phát sinh', data.total.issued], ['Đã thu gốc', data.total.paidPrincipal],
    ['Giảm do trả hàng', data.total.returned], ['Điều chỉnh khác', data.total.adjustments], ['Gốc cuối kỳ', data.total.closing],
    ['Lãi trong hạn', data.total.regular], ['Lãi quá hạn', data.total.late], ['Lãi đã thu', data.total.paidInterest],
    ['Giảm lãi', data.total.waived], ['Lãi còn thu cuối kỳ', data.total.closingInterest], ['Dự kiến ngoài sổ hiện tại', data.projected],
  ] : [
    ['Bán trước giảm giá', data.beforeDiscount], ['Giảm giá đã trừ', data.sales.totals.discount],
    ['Trả hàng', data.sales.totals.returnValue], ['Giá vốn xuất bán', data.sales.totals.costOfGoods],
    ['Tiền thực thu', data.cash.totals.receivedAmount], ['Tiền hoàn', data.cash.totals.refundedAmount],
    ['Thu ròng', data.cash.totals.netReceivedAmount], ['Trong thực thu có lãi', data.total.paidInterest],
  ]
  async function run(download: boolean) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      if (download) {
        const file = await apiBlob(path + '/' + kind + '/export' + query)
        saveBlob(file.blob, file.fileName ?? kind + '.xlsx')
      } else {
        setStatement({ key: query, data: await api<Statement>(path + query) })
      }
    } catch {
      setError('Không tải được báo cáo. Kiểm tra kỳ và thử lại.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  const disabled = pending || !fromDate || !toDate || fromDate > toDate
  return <section aria-label={'Đối soát ' + label} className={compact ? 'min-w-0 text-sm lg:max-w-md' : 'rounded-xl border border-slate-200 bg-white p-4 text-sm'}>
    <div className={`flex flex-wrap items-center gap-3 ${compact ? 'justify-end' : ''}`}>
      <button className={`font-semibold text-emerald-800 disabled:opacity-50 ${compact ? 'text-xs' : ''}`} disabled={disabled}
        onClick={() => data ? setStatement(undefined) : void run(false)} type="button">
        {data ? 'Ẩn chi tiết' : 'Đối soát ' + label}
      </button>
      {!compact && <span className="grow text-xs text-slate-500">{debt ? 'Theo kỳ thu nợ. Hạn mức, dự báo, vụ và tuổi nợ lấy tại ngày xuất.' : 'Toàn cửa hàng theo kỳ đang chọn.'}</span>}
      <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 disabled:opacity-50"
        disabled={disabled} onClick={() => void run(true)}><Download size={16} />{pending ? 'Đang tải…' : compact && debt ? 'Xuất Excel tổng hợp' : 'Xuất Excel ' + label}</button>
    </div>
    {compact && <p className="mt-2 text-xs text-slate-500 lg:text-right">Tệp công nợ tổng hợp, kỳ thu nợ {fromDate.split('-').reverse().join('/')} – {toDate.split('-').reverse().join('/')}. Đổi kỳ trong Thu hồi nợ. Tuổi nợ và vụ mùa lấy tại ngày xuất.</p>}
    {error && <p role="alert" className="mt-2 text-rose-700">{error}</p>}
    {data && <dl className={`mt-4 grid gap-3 sm:grid-cols-2 ${compact ? 'rounded-xl border border-slate-200 bg-white p-3' : 'lg:grid-cols-4'}`}>
      {metrics.map(([name, amount]) => <div key={name}><dt className="text-xs text-slate-500">{name}</dt>
        <dd className="font-medium tabular-nums">{formatVnd(amount)}</dd></div>)}
    </dl>}
  </section>
}
