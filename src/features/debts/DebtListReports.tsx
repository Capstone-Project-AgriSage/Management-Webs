import ListReportCards from '@/features/agent/reports/ListReportCards'
import type { ReceiptSummary } from './receiptSummary'

type Props = {
  title: string
  unit: string
  count?: number
  loading: boolean
  error?: boolean
  amount?: number
  overdue?: number
  paid?: number
}

export function DebtListReport({ title, unit, count, loading, error, amount, overdue, paid }: Props) {
  return <ListReportCards title={title} totalLabel={`Tổng ${unit}`} unit={unit} totalCount={count ?? null} loading={loading} error={error}
    metrics={[
      { label: 'Tổng dư nợ', value: amount ?? null, kind: 'money', note: 'Còn phải thu theo bộ lọc' },
      { label: 'Nợ quá hạn', value: overdue ?? null, kind: 'money', note: 'Đã qua hạn trả' },
      unit === 'khoản nợ' && paid != null
        ? { label: 'Đã trả', value: paid, kind: 'money', note: 'Trên các khoản đã lọc' }
        : { label: 'Nợ trong hạn', value: amount == null || overdue == null ? null : amount - overdue, kind: 'money', note: 'Bao gồm khoản đến hạn hôm nay' },
    ]} />
}

export function ReceiptReport({ pending = false, sample = false, count, summary, loading, error }: {
  pending?: boolean; sample?: boolean; count?: number; summary?: ReceiptSummary | null; loading: boolean; error?: boolean
}) {
  return <ListReportCards title={sample ? 'Tổng hợp phiếu mẫu' : pending ? 'Tổng hợp chuyển khoản chờ duyệt' : 'Tổng hợp lịch sử thu nợ'}
    totalLabel="Tổng số phiếu" unit="phiếu" totalCount={count ?? null} loading={loading} error={error}
    metrics={[
      { label: pending ? 'Số tiền chờ duyệt' : 'Tổng giá trị phiếu', value: summary?.amount ?? null, kind: 'money', note: 'Toàn bộ kết quả theo bộ lọc' },
      { label: 'Trung bình mỗi phiếu', value: summary?.count ? Math.round(summary.amount / summary.count) : null, kind: 'money', note: 'Theo các phiếu đã lọc' },
      { label: pending ? 'Phiếu tạo hôm nay' : 'Phiếu xác nhận hôm nay', value: summary?.today ?? null, note: 'Trong kết quả theo bộ lọc' },
    ]} />
}
