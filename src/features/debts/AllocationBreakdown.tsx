import type { AllocationPreview } from '@/api/debtApi'
import { formatVnd } from '@/utils/money'

export default function AllocationBreakdown({ data }: { data: AllocationPreview }) {
  const parts: [string, number, number][] = [
    ['Lãi trong kỳ', data.interestBefore, data.toInterest! - data.toOverdueInterest],
    ['Lãi quá hạn', data.overdueInterestBefore, data.toOverdueInterest],
    ['Nợ gốc', data.principalBefore, data.toPrincipal!],
  ]
  return <section className="rounded-lg bg-emerald-50 p-3 text-sm tabular-nums text-emerald-950" aria-live="polite">
    <p className="mb-1 font-semibold">Phân bổ {formatVnd(data.amount)}</p>
    <table className="w-full text-right text-xs sm:text-sm"><thead><tr><th className="text-left">Khoản</th><th>Trước thu</th><th>Số thu</th></tr></thead>
      <tbody>{parts.map(([label, before, received]) => <tr key={label}><th className="text-left font-normal">{label}</th><td>{formatVnd(before)}</td><td>{formatVnd(received)}</td></tr>)}</tbody>
    </table>
    <p className="mt-1 font-semibold">Còn nợ sau thu {formatVnd(data.principalBefore + data.interestBefore + data.overdueInterestBefore - data.amount)}</p>
  </section>
}
