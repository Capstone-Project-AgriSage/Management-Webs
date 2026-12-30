import type { DebtExtensionQuote } from '@/api/debtApi'
import { formatDay } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'

export default function ExtensionReview({ quote }: { quote: DebtExtensionQuote }) {
  return <section aria-label="Dự kiến sau khi đổi hạn" className="space-y-2 rounded-lg bg-emerald-50 p-3 text-sm text-slate-800">
    <strong>{formatDay(quote.oldDueDate)} → {formatDay(quote.newDueDate)} · {quote.changedCount} kỳ thay đổi</strong>
    <p>Tổng còn phải thu {formatVnd(quote.outstanding)}, gồm {formatVnd(quote.accruedInterest)} lãi đã tính đến {formatDay(quote.asOf)}.</p>
    <p>{quote.chargeInterest ? 'Tính theo lãi suất đã thỏa thuận.' : 'Không tính thêm lãi trong phần kéo dài.'} Giữ nguyên lãi đã phát sinh.</p>
    <dl className="grid grid-cols-2 gap-2 tabular-nums">
      <div><dt>Lãi dự kiến trước</dt><dd>{formatVnd(quote.upcomingBefore)}</dd></div>
      <div><dt>Lãi dự kiến sau</dt><dd>{formatVnd(quote.upcomingAfter)}</dd></div>
      <div><dt>Tổng trước</dt><dd className="font-semibold">{formatVnd(quote.outstanding + quote.upcomingBefore)}</dd></div>
      <div><dt>Tổng sau</dt><dd className="font-semibold">{formatVnd(quote.outstanding + quote.upcomingAfter)}</dd></div>
    </dl>
    <p className="text-xs">Ước tính khi trả đúng lịch. Khoản quá hạn tính đến hôm nay. Trễ hạn mới vẫn áp dụng điều khoản đã chốt.</p>
  </section>
}
