import { useState, useEffect, useMemo } from 'react'
import { usePageHeader } from '@/context/PageHeaderContext'
import { reportsApi, type DeliveryReportResponse } from '@/api/reportsApi'
import { useToast } from '@/context/ToastContext'
import ListToolbar from '@/components/ui/ListToolbar'
import FilterSelect from '@/components/ui/FilterSelect'
import Button from '@/components/ui/Button'
import KpiCard from '@/components/ui/KpiCard'

import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Cell, PieChart, Pie } from 'recharts'
import { isoDateOffsetFromToday } from '@/utils/date'
import { FAILURE_REASON_LABEL, labelOf } from '@/utils/deliveryLabels'
import DateInput from '@/components/ui/DateInput'

const INCIDENT_LABELS: Record<string, string> = {
  GOODS_DAMAGED: 'Hàng bị hư hỏng',
  VEHICLE_ACCIDENT: 'Tai nạn / xe hỏng',
  CUSTOMER_REFUSED_AT_DOOR: 'Khách từ chối ngay tại cửa',
  ADDRESS_NOT_FOUND: 'Không tìm thấy địa chỉ',
  OTHER: 'Khác',
}

const COLORS = ['#22c55e', '#eab308', '#ef4444', '#3b82f6', '#a855f7', '#f97316', '#64748b']

export default function DeliveryReportsPage() {
  usePageHeader({ title: 'Báo cáo giao hàng', subtitle: 'Thống kê hiệu quả giao hàng của tài xế' })
  const { showToast } = useToast()

  const [fromDate, setFromDate] = useState(isoDateOffsetFromToday(-30))
  const [toDate, setToDate] = useState(isoDateOffsetFromToday(0))
  const [groupBy, setGroupBy] = useState<'STAFF' | 'DAY'>('STAFF')

  const [loading, setLoading] = useState(false)
  const [data, setData] = useState<DeliveryReportResponse | null>(null)

  const fetchReport = async (params = { fromDate, toDate, groupBy }) => {
    try {
      setLoading(true)
      const res = await reportsApi.getDeliveryReports(params)
      setData(res)
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi tải báo cáo', 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchReport()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const failurePieData = useMemo(() => {
    if (!data) return []
    return data.failureReasons.map((f) => ({
      name: labelOf(FAILURE_REASON_LABEL, f.code),
      value: f.count,
    }))
  }, [data])

  const incidentPieData = useMemo(() => {
    if (!data) return []
    return data.incidents.map((i) => ({
      name: INCIDENT_LABELS[i.incidentType] || i.incidentType,
      value: i.open + i.resolved,
    }))
  }, [data])

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg pb-10">
      <ListToolbar onClear={() => {
        const defaults = { fromDate: isoDateOffsetFromToday(-30), toDate: isoDateOffsetFromToday(0), groupBy: 'STAFF' as const }
        setFromDate(defaults.fromDate); setToDate(defaults.toDate); setGroupBy(defaults.groupBy)
        void fetchReport(defaults)
      }} disabled={loading} actions={<Button icon="search" onClick={() => void fetchReport()} disabled={loading}>Xem báo cáo</Button>}>
        <label className="block flex-1 min-w-[200px]">
          <span className="font-label-md text-label-md text-on-surface-variant block mb-1">Từ ngày</span>
          <DateInput
            className="w-full h-10 px-3 bg-white border border-outline-variant rounded focus:border-primary focus:ring-1 focus:ring-primary text-sm"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
          />
        </label>
        <label className="block flex-1 min-w-[200px]">
          <span className="font-label-md text-label-md text-on-surface-variant block mb-1">Đến ngày</span>
          <DateInput
            className="w-full h-10 px-3 bg-white border border-outline-variant rounded focus:border-primary focus:ring-1 focus:ring-primary text-sm"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
          />
        </label>
        <FilterSelect label="Gộp báo cáo theo" value={groupBy} onChange={value => setGroupBy(value as 'STAFF' | 'DAY')} options={[{ value: 'STAFF', label: 'Theo tài xế' }, { value: 'DAY', label: 'Theo ngày' }]} />
      </ListToolbar>

      {loading && !data && (
        <div className="py-20 text-center text-on-surface-variant">Đang phân tích dữ liệu...</div>
      )}

      {data && (
        <>
          {/* Tổng quan */}
          <div className="agrisage-summary-grid grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4" aria-busy={loading}>
            <KpiCard title="Tổng số chuyến" value={loading ? '…' : data.totals.deliveries} subtitle="Trong kỳ báo cáo đã tải" />
            <KpiCard title="Lượt giao hàng" value={loading ? '…' : data.totals.attempts} subtitle="Trong kỳ báo cáo đã tải" />
            <KpiCard title="Giao thành công" value={loading ? '…' : data.totals.successful} subtitle={`Tỷ lệ ${(data.totals.successRate * 100).toFixed(0)}% trong kỳ báo cáo`} />
            <KpiCard title="Giao thất bại" value={loading ? '…' : data.totals.failed} subtitle="Trong kỳ báo cáo đã tải" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-space-md">
            {/* Chart: Hiệu suất theo tài xế / ngày */}
            <div className="lg:col-span-2 flex min-w-0 flex-col">
              <h3 className="font-title-md text-title-md font-bold text-on-surface mb-space-lg">
                {groupBy === 'STAFF' ? 'Kết quả giao hàng theo tài xế' : 'Tiến độ giao hàng theo ngày'}
              </h3>
              <div className="h-[400px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.rows} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <Tooltip
                      contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                      cursor={{ fill: '#f1f5f9' }}
                    />
                    <Legend wrapperStyle={{ paddingTop: '20px' }} />
                    <Bar dataKey="successful" name="Thành công" stackId="a" fill="#22c55e" radius={[0, 0, 4, 4]} />
                    <Bar dataKey="partial" name="Giao một phần" stackId="a" fill="#eab308" />
                    <Bar dataKey="failed" name="Thất bại" stackId="a" fill="#ef4444" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="overflow-x-auto">
                <table aria-label="Chi tiết hiệu quả giao hàng" className="w-full min-w-[640px] text-sm text-left">
                  <thead><tr className="border-b border-outline-variant">{[groupBy === 'STAFF' ? 'Tài xế' : 'Ngày', 'Chuyến', 'Lượt giao', 'Thành công', 'Giao một phần', 'Thất bại'].map(label => <th key={label} className="px-3 py-2 whitespace-nowrap">{label}</th>)}</tr></thead>
                  <tbody>{data.rows.map(row => <tr key={row.key} className="border-b border-outline-variant/50"><th scope="row" className="px-3 py-2 font-medium">{row.label || row.key}</th>{[row.deliveries, row.attempts, row.successful, row.partial, row.failed].map((value, index) => <td key={index} className="px-3 py-2 tabular-nums">{value}</td>)}</tr>)}{data.rows.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-on-surface-variant">Không có dữ liệu giao hàng trong kỳ.</td></tr>}</tbody>
                </table>
              </div>
            </div>

            {/* Phân tích lý do */}
            <div className="flex flex-col gap-space-md">
              <div className="flex-1 flex flex-col">
                <h3 className="font-title-md text-title-md font-bold text-on-surface mb-space-md">Lý do thất bại</h3>
                {failurePieData.length > 0 ? (
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={failurePieData} cx="50%" cy="50%" innerRadius={40} outerRadius={70} paddingAngle={2} dataKey="value">
                          {failurePieData.map((_, index) => <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />)}
                        </Pie>
                        <Tooltip />
                        <Legend verticalAlign="bottom" height={36} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-sm text-on-surface-variant bg-surface-container-low rounded">
                    Không có dữ liệu
                  </div>
                )}
                <table aria-label="Chi tiết lý do giao thất bại" className="mt-3 w-full text-sm text-left">
                  <thead><tr className="border-b border-outline-variant"><th className="px-2 py-2">Lý do</th><th className="px-2 py-2 text-right">Số lần</th></tr></thead>
                  <tbody>{data.failureReasons.map(reason => <tr key={reason.code}><th scope="row" className="px-2 py-2 font-normal">{labelOf(FAILURE_REASON_LABEL, reason.code)}</th><td className="px-2 py-2 text-right tabular-nums">{reason.count}</td></tr>)}</tbody>
                </table>
              </div>

              <div className="flex-1 flex flex-col">
                <h3 className="font-title-md text-title-md font-bold text-on-surface mb-space-md">Sự cố trên đường</h3>
                {incidentPieData.length > 0 ? (
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={incidentPieData} cx="50%" cy="50%" outerRadius={70} dataKey="value">
                          {incidentPieData.map((_, index) => <Cell key={`cell-${index}`} fill={COLORS[(index + 3) % COLORS.length]} />)}
                        </Pie>
                        <Tooltip />
                        <Legend verticalAlign="bottom" height={36} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-sm text-on-surface-variant bg-surface-container-low rounded">
                    Không có dữ liệu
                  </div>
                )}
                <table aria-label="Chi tiết sự cố giao hàng" className="mt-3 w-full text-sm text-left">
                  <thead><tr className="border-b border-outline-variant"><th className="px-2 py-2">Sự cố</th><th className="px-2 py-2 text-right">Đang xử lý</th><th className="px-2 py-2 text-right">Đã xử lý</th></tr></thead>
                  <tbody>{data.incidents.map(incident => <tr key={incident.incidentType}><th scope="row" className="px-2 py-2 font-normal">{INCIDENT_LABELS[incident.incidentType] || incident.incidentType}</th><td className="px-2 py-2 text-right tabular-nums">{incident.open}</td><td className="px-2 py-2 text-right tabular-nums">{incident.resolved}</td></tr>)}</tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}



