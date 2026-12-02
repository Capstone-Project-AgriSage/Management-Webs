import KpiCard from '@/components/ui/KpiCard'
import { formatQty } from '@/utils/units'

export default function StockHistorySummary({ label, metrics, loading, unit }: {
  label: string
  metrics: { title: string; value?: number; note?: string }[]
  loading: boolean
  unit?: string
}) {
  return <section aria-label={label} aria-busy={loading}
    className="agrisage-summary-grid grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {metrics.map(metric => <KpiCard key={metric.title} title={metric.title}
      value={loading
        ? <span aria-hidden="true" className="inline-block h-5 w-14 animate-pulse rounded bg-slate-100" />
        : metric.value === undefined ? '—' : formatQty(metric.value)}
      valueSuffix={!loading && metric.value !== undefined && unit ? <span className="text-xs text-slate-500">{unit}</span> : undefined}
      subtitle={metric.note ?? 'Toàn bộ kết quả theo bộ lọc'} />)}
  </section>
}
