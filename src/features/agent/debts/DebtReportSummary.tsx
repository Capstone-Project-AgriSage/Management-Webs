import type { ReactNode } from 'react'
import KpiCard from '@/components/ui/KpiCard'

export interface DebtReportMetric { title: string; value: ReactNode; subtitle: string }

export default function DebtReportSummary({ metrics, loading, unavailable = false }: { metrics: DebtReportMetric[]; loading: boolean; unavailable?: boolean }) {
  return <section aria-label="Tổng quan báo cáo" aria-busy={loading} className="agrisage-summary-grid grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
    {metrics.map(metric => <KpiCard key={metric.title} title={metric.title} value={loading ? '…' : unavailable ? '—' : metric.value} subtitle={metric.subtitle} />)}
  </section>
}
