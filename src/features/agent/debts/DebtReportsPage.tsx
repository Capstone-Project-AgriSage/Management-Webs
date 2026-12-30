import { Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import FinancialExport from '@/features/agent/reports/FinancialExport'
import { usePagination } from '@/hooks/usePagination'
import Pagination from '@/components/ui/Pagination'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import { Choice, Panel, ReportTools } from './ReportTools'
import { useState, useCallback, Fragment } from 'react';
import SectionTabs from '@/components/ui/SectionTabs'
import { useReportData } from '@/features/agent/reports/useReportData'
import './debtReports.css'
import DebtBySeasonSection from './DebtBySeasonSection'
import DebtReportSummary from './DebtReportSummary'
import { businessReportsApi } from '@/api/businessReportsApi'
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { usePageHeader } from '@/context/PageHeaderContext';
import { reportsApi, type Receipt } from '@/api/reportsApi';
import { formatVnd, formatVndShort } from '@/utils/money';
import { formatDay, todayVn, useRoleBase } from '@/utils/creditLabels';
import DateInput from '@/components/ui/DateInput'

// Chart chrome per the data-viz spec: one series → one hue (validated), thin bars with a 4px data-end,
// hairline solid grid, axis text in muted ink, hover tooltip; every chart has a table beside it.
const SERIES = '#3b82f6'
const GRID = '#e7e5e4'
const AXIS_TEXT = '#6b6a66'
const BAR_SIZE = 24

const AGING_BUCKETS: { key: 'notDue' | 'days1To30' | 'days31To60' | 'days61To90' | 'over90'; label: string }[] = [
  { key: 'notDue', label: 'Trong hạn' },
  { key: 'days1To30', label: '1–30 ngày' },
  { key: 'days31To60', label: '31–60 ngày' },
  { key: 'days61To90', label: '61–90 ngày' },
  { key: 'over90', label: 'Trên 90 ngày' },
]


const METHOD_LABEL: Record<string, string> = { CASH: 'Tiền mặt', PAYOS: 'payOS', BANK_TRANSFER: 'Chuyển khoản' }

const firstOfMonth = () => `${todayVn().slice(0, 8)}01`

function MoneyTooltip({ active, payload, label }: { active?: boolean; payload?: { value: number; payload: { count?: number } }[]; label?: string }) {
  if (!active || !payload?.length) return null
  const p = payload[0]
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-md text-xs">
      <div className="font-semibold text-slate-900">{label}</div>
      <div className="text-slate-700 tabular-nums mt-0.5">{formatVnd(p.value)}</div>
      {p.payload.count != null && <div className="text-slate-500">{p.payload.count} lần thu</div>}
    </div>
  )
}

function ColumnChart({ data, ariaLabel }: { data: { name: string; value: number; count?: number }[]; ariaLabel: string }) {
  return (
    <div className="h-[190px]" role="img" aria-label={ariaLabel}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <CartesianGrid vertical={false} stroke={GRID} strokeWidth={1} />
          <XAxis dataKey="name" tickLine={false} axisLine={{ stroke: GRID }} tick={{ fill: AXIS_TEXT, fontSize: 11 }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: AXIS_TEXT, fontSize: 11 }} tickFormatter={(v: number) => formatVndShort(v)} width={90} />
          <Tooltip cursor={{ fill: '#f1f5f9' }} content={<MoneyTooltip />} />
          <Bar isAnimationActive={false} dataKey="value" fill={SERIES} maxBarSize={BAR_SIZE} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// FLOW_3 §8 (Manage): debt aging, collections and debt by customer group.
export default function DebtReportsPage() {
  const { currentRole } = useAuth()
  const { has } = usePermission()
  if (currentRole === 'agent' && has('DEBT.READ') && has('REPORTS.READ')) {
    return <Navigate replace to="/agent/debts?tab=reports" />
  }
  return <StandaloneReport />
}

function StandaloneReport() {
  usePageHeader({ title: 'Báo cáo công nợ', subtitle: 'Theo dõi dư nợ, thu hồi nợ và rủi ro theo nhóm khách hàng, vụ mùa' })
  return <DebtReports />
}

const dimensions: [string,string][] = [
  ['DAY','Ngày thu'], ['WEEK','Tuần'], ['MONTH','Tháng'], ['CUSTOMER','Khách hàng'],
  ['GROUP','Nhóm khách hàng'], ['STAFF','Nhân viên'], ['METHOD','Phương thức'],
]

function collect(receipts: Receipt[], by: string) {
  const rows = new Map<string,{key:string; name:string; value:number; count:number; receipts:Receipt[]}>()
  for (const r of receipts) {
    let key = r.day
    let name = formatDay(key)
    if (by === 'WEEK') {
      const date = new Date(r.day+'T00:00:00Z')
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay()+6)%7)
      key = date.toISOString().slice(0,10)
      name = 'Tuần từ '+formatDay(key)
    } else if (by === 'MONTH') {
      key = r.day.slice(0,7)
      name = key.split('-').reverse().join('/')
    } else if (by === 'CUSTOMER') {
      key = r.farmerProfileId
      name = r.fullName+' · '+key.slice(0,8)
    } else if (by === 'GROUP') {
      key = r.customerGroup?.id ?? '-'
      name = r.customerGroup?.name ?? 'Chưa phân nhóm'
    } else if (by === 'STAFF') {
      key = r.staffId ?? 'PAYOS'
      name = r.staffName
    } else if (by === 'METHOD') {
      key = r.method
      name = METHOD_LABEL[key] ?? key
    }
    const row = rows.get(key) ?? {key,name,value:0,count:0,receipts:[] as Receipt[]}
    row.value += r.amount
    row.count++
    row.receipts.push(r)
    rows.set(key,row)
  }
  return [...rows.values()].sort((a,b) => ['DAY','WEEK','MONTH'].includes(by) ? a.key.localeCompare(b.key) : b.value-a.value)
}

const pct = (n:number,d:number) => d ? (100*n/d).toLocaleString('vi-VN',{maximumFractionDigits:1})+'%' : '—'
const width = (n:number,d:number) => (d ? Math.max(0,Math.min(100,n/d*100)) : 0)+'%'

export function DebtReports({ embedded = false, revision = 0 }: { embedded?: boolean; revision?: number }) {
  const { has } = usePermission()
  const [report, setReport] = useState<'aging' | 'collections' | 'groups' | 'seasons'>('aging')
  const [asOf, setAsOf] = useState(todayVn)
  const [fromDate, setFromDate] = useState(firstOfMonth)
  const [toDate, setToDate] = useState(todayVn)
  const [groupBy, setGroupBy] = useState('DAY')
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState('')
  const [tier, setTier] = useState('')
  const [segment, setSegment] = useState('')
  const [expanded, setExpanded] = useState('')
  const base = useRoleBase()
  const navigate = useNavigate()
  const problem = report === 'aging' && (!asOf || asOf > todayVn()) ? 'Chọn ngày xem tuổi nợ hợp lệ.'
    : report === 'collections' && (!fromDate || !toDate || fromDate > toDate || toDate > todayVn() || Date.parse(toDate) - Date.parse(fromDate) > 365 * 86400000)
      ? 'Chọn kỳ thu hợp lệ, tối đa 366 ngày.' : null
  const load = useCallback(async (signal: AbortSignal) => {
    void revision
    if (report === 'aging') return { aging: await reportsApi.getDebtAging({ asOf }, signal) }
    if (report === 'collections') return { collections: await reportsApi.getDebtCollections({ fromDate, toDate, groupBy: 'DAY' }, signal) }
    if (report === 'groups') {
      const [groups, credit] = await Promise.all([reportsApi.getDebtByGroup(signal), businessReportsApi.creditExposure(signal)])
      return { groups, credit }
    }
    return {}
  }, [report, asOf, fromDate, toDate, revision])
  const { data, loading, error, refresh } = useReportData(load, problem)
  const state = { loading, refresh }
  const aging = data?.aging?.rows ?? []
  const groups = data?.groups?.rows ?? []
  const options = new Map<string, string>()
  for (const r of report === 'aging' ? aging : groups) options.set(r.customerGroup?.id ?? '-', r.customerGroup?.name ?? 'Chưa phân nhóm')
  const groupPicker = <Choice title="Nhóm khách hàng" value={group} change={setGroup} options={[[ '', 'Tất cả nhóm' ], ...options]} />
  const matches = (r: {customerGroup: {id: string} | null}) => !group || (r.customerGroup?.id ?? '-') === group
  const filtered = aging.filter(r => matches(r) && [r.fullName, r.phoneNumber, r.farmerProfileId].some(v => v?.toLowerCase().includes(search.trim().toLowerCase())))
    .sort((a,b) => (b.total-b.notDue) - (a.total-a.notDue) || b.total-a.total)
  const amounts = AGING_BUCKETS.map(b => filtered.reduce((sum,r) => sum+r[b.key],0))
  const total = amounts.reduce((a,b) => a+b,0)
  const overdue = total - amounts[0]
  const detail = filtered.filter(r => !segment || (segment === 'late' ? r.total > r.notDue : segment === 'current' ? r.total === r.notDue : r[AGING_BUCKETS[Number(segment)].key] > 0))
  const pages = usePagination(detail,10,[asOf,group,search,segment].join('|'))
  let degree = 0
  const colors = ['#16804b','#eab308','#f97316','#dc2626','#991b1b']
  const gradient = amounts.map((v,i) => {
    const start = degree
    degree += total ? v / total * 360 : 0
    return colors[i]+' '+start+'deg '+degree+'deg'
  })
  const entries = data?.collections?.receipts
  const collected = data?.collections?.totals.collectedAmount ?? 0
  const count = data?.collections?.totals.paymentCount ?? 0
  const activeGrouping = entries || !data?.collections ? groupBy : 'DAY'
  const series = entries ? collect(entries,activeGrouping) : (data?.collections?.rows ?? []).map(r => ({
    key: r.key ?? '', name: formatDay(r.key), value: r.collectedAmount, count: r.paymentCount, receipts: [] as Receipt[]
  }))
  const periods = usePagination(series,10,[fromDate,toDate,groupBy].join('|'))
  const period = formatDay(fromDate)+' – '+formatDay(toDate)
  const credit = new Map(data?.credit?.rows.map(r => [r.farmerProfileId,r]))
  const tiers = new Map<string,string>()
  for (const g of groups) for (const m of g.members ?? []) tiers.set(m.creditTier?.id ?? '-',m.creditTier?.name ?? 'Chưa gắn hạng')
  const risk = groups.filter(matches).map(g => {
    const members = g.members?.filter(m => !tier || (m.creditTier?.id ?? '-') === tier)
    const balance = members?.reduce((s,m) => s+m.outstanding,0) ?? g.outstanding
    const late = members?.reduce((s,m) => s+m.overdueAmount,0) ?? g.overdueAmount
    const limit = members?.reduce((s,m) => s+m.creditLimit,0) ?? g.totalCreditLimit
    const used = members?.reduce((s,m) => s+(m.usedCredit ?? credit.get(m.farmerProfileId)?.exposure ?? 0),0) ?? balance
    const available = members?.reduce((s,m) => s+(m.availableCredit ?? credit.get(m.farmerProfileId)?.availableCredit ?? 0),0)
    const near = members?.filter(m => {
      const c = credit.get(m.farmerProfileId)
      return c && c.status === 'ACTIVE' && c.creditLimit > 0 && c.exposure >= c.creditLimit * .9
    }).length
    return { id:g.customerGroup?.id ?? '-', name:g.customerGroup?.name ?? 'Chưa phân nhóm', members, balance, late, limit, used, available, near,
      debtors:members?.filter(m => m.outstanding>0).length ?? g.customersWithDebt }
  }).filter(r => !tier || r.members?.length).sort((a,b) => b.balance-a.balance)
  const groupPages = usePagination(risk,10,group+'|'+tier)
  const sum = (key:'debtors'|'limit'|'used'|'near') => risk.reduce((s,r) => s+(r[key] ?? 0),0)
  const open = (key:string) => setExpanded(expanded === key ? '' : key)
  const red = 'text-red-600'
  const blue = 'text-blue-600'
  const agingHeaders = ['Khách hàng','ID hồ sơ','Nhóm khách hàng',...AGING_BUCKETS.map(b=>b.label),'Tổng quá hạn','Tổng dư nợ']
  const groupHeaders = ['Nhóm khách hàng','Tổng khách','Đang nợ','Dư nợ','Quá hạn','Tỷ lệ quá hạn','Tổng hạn mức','Còn khả dụng','Dùng hạn mức']
  const dimension = dimensions.find(([id])=>id===activeGrouping)![1]
  const alert = problem || error
  const ready = !alert && !loading

  return <div className={'debt-report-workspace min-w-0 space-y-4 '+(embedded ? '' : 'max-w-[1400px] mx-auto p-4')}>
    <div className={embedded ? 'border-t border-slate-200 pt-6' : ''}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        {embedded && <header>
          <h2 className="text-xl font-bold text-slate-900">Báo cáo công nợ</h2>
          <p className="mt-1 text-sm text-slate-500">{report === 'aging' ? 'Dư nợ từng khách theo hạn trả tại ngày ' + formatDay(asOf)
            : report === 'collections' ? 'Phiếu đã thu từ ' + formatDay(fromDate) + ' đến ' + formatDay(toDate)
            : report === 'groups' ? 'Hạn mức và dư nợ theo nhóm ngày ' + formatDay(todayVn())
            : 'Theo vụ phát sinh và vụ đang thu. Vụ đã chốt giữ số liệu tại ngày chốt.'}</p>
          <p className="mt-1 text-xs text-slate-500">Chọn Đối soát công nợ để xem tiền gốc, lãi trong kỳ, lãi quá hạn và lãi đã thu.</p>
        </header>}
        <FinancialExport kind="debt" fromDate={fromDate} toDate={toDate} compact />
      </div>
      <div className="dr-categories" role="group" aria-label="Chọn báo cáo công nợ">
        {([
          ['aging', 'Tuổi nợ'], ['collections', 'Thu hồi nợ'],
          ['groups', 'Nhóm khách hàng'], ['seasons', 'Vụ mùa'],
        ] as const).map(([id, label]) => {
          if (id === 'seasons' && !has('DEBT.READ_DASHBOARD')) return null
          return <button type="button" key={id} aria-pressed={report === id}
            onClick={() => {
              if (report === id) return
              setReport(id)
              setGroup('')
              setExpanded('')
            }}>
            {label}
          </button>
        })}
      </div>
    </div>
    {report === 'aging' && <ReportTools {...state} name={'Tuổi nợ '+asOf} reset={()=>{setAsOf(todayVn());setGroup('');setSearch('');setSegment('')}}
      rows={[agingHeaders,...detail.map(r=>[r.fullName ?? '',r.farmerProfileId,r.customerGroup?.name ?? '',...AGING_BUCKETS.map(b=>r[b.key]),r.total-r.notDue,r.total])]}>
      <label>Tại ngày<DateInput className="w-full" value={asOf} max={todayVn()} onChange={e=>setAsOf(e.target.value)}/></label>
      {groupPicker}
      <label>Khách hàng<input type="search" placeholder="Tên, điện thoại hoặc ID" value={search} onChange={e=>setSearch(e.target.value)}/></label>
    </ReportTools>}
    {report === 'collections' && <ReportTools {...state} name={'Thu hồi nợ '+fromDate+' '+toDate} reset={()=>{setFromDate(firstOfMonth());setToDate(todayVn());setGroupBy('DAY');setExpanded('')}}
      rows={[[dimension,'Số lần thu','Đã thu'],...series.map(r=>[r.name,r.count,r.value]),...(series.length?[['Tổng cộng',count,collected]]:[])]}>
      <label>Từ ngày<DateInput className="w-full" value={fromDate} max={toDate} onChange={e=>setFromDate(e.target.value)}/></label>
      <label>Đến ngày<DateInput className="w-full" value={toDate} min={fromDate} max={todayVn()} onChange={e=>setToDate(e.target.value)}/></label>
      <Choice title="Nhóm báo cáo theo" value={activeGrouping} change={v=>{setGroupBy(v);setExpanded('')}} options={data?.collections && !entries ? dimensions.slice(0,1) : dimensions}/>
    </ReportTools>}
    {report === 'groups' && <ReportTools {...state} name={'Công nợ theo nhóm '+todayVn()} reset={()=>{setGroup('');setTier('')}}
      rows={[groupHeaders,...risk.map(r=>[r.name,r.members?.length ?? '—',r.debtors,r.balance,r.late,pct(r.late,r.balance),r.limit,r.available ?? '—',pct(r.used,r.limit)])]}>
      {groupPicker}<Choice title="Hạng tín dụng" value={tier} change={setTier} options={[['','Tất cả hạng tín dụng'],...tiers]}/>
    </ReportTools>}
    {alert && <p role="alert" className="text-red-700">{alert} {error && <button onClick={refresh}>Thử lại</button>}</p>}
    {loading && report!=='seasons' && <p role="status">Đang tải báo cáo…</p>}
    {ready && report==='aging' && <>
      <DebtReportSummary loading={false} metrics={[
        {title:'Tổng dư nợ',value:formatVnd(total),subtitle:'Tại ngày '+formatDay(asOf)},
        {title:'Nợ quá hạn',value:formatVnd(overdue),subtitle:'Tổng các khoản đã qua hạn trả',color:red},
        {title:'Tỷ lệ nợ quá hạn',value:pct(overdue,total),subtitle:'Trên tổng dư nợ',color:red},
        {title:'Khách hàng quá hạn',value:filtered.filter(r=>r.total>r.notDue).length,subtitle:'Trong '+filtered.length+' khách đang nợ'}
      ]}/>
      <Panel title="Cơ cấu dư nợ theo tuổi nợ">
        <div className="flex flex-wrap items-center justify-evenly gap-5">
          <div className="dr-ring" style={{background: total ? 'conic-gradient('+gradient.join(',')+')' : '#e2e8f0'}}>
            <div>Tổng dư nợ<strong>{formatVndShort(total)}</strong></div>
          </div>
          <div className="w-full max-w-md">{AGING_BUCKETS.map((b,i)=>
            <button key={b.key} className="dr-legend" aria-pressed={segment===String(i)} onClick={()=>setSegment(segment===String(i)?'':String(i))}>
              <i style={{background:colors[i]}}/>{i>0 && i<4?'Quá hạn ':''}{b.label}<strong>{formatVnd(amounts[i])}</strong>
            </button>)}</div>
        </div>
      </Panel>
      <Panel title="Chi tiết tuổi nợ khách hàng">
        <SectionTabs label="Lọc bảng tuổi nợ" pressed active={segment} onChange={setSegment} items={[
          {id:'',label:'Tất cả'},{id:'current',label:'Trong hạn'},{id:'late',label:'Có nợ quá hạn'},
          ...(/^\d$/.test(segment)?[{id:segment,label:AGING_BUCKETS[Number(segment)].label}]:[])
        ]}/>
        <div className="overflow-x-auto"><table className="debt-aging-table"><thead><tr><th>Khách hàng</th>{agingHeaders.slice(3).map(h=><th key={h}>{h}</th>)}{has('DEBT.READ')&&<th>Thao tác</th>}</tr></thead>
        <tbody>{pages.paginated.map(r=><tr key={r.farmerProfileId}>
          <td><strong>{r.fullName}</strong><small title={r.farmerProfileId}>{r.farmerProfileId.slice(0,8)} · {r.customerGroup?.name ?? 'Chưa phân nhóm'}</small></td>
          {AGING_BUCKETS.map((b,i)=><td key={b.key} data-label={b.label} style={{color:r[b.key] ? i===1?'#a16207':colors[i] : '#94a3b8'}}>{r[b.key]?formatVnd(r[b.key]):'–'}</td>)}
          <td data-label="Tổng quá hạn" className={r.total>r.notDue ? red : ''}>{formatVnd(r.total-r.notDue)}</td><td data-label="Tổng dư nợ"><strong>{formatVnd(r.total)}</strong></td>
          {has('DEBT.READ')&&<td><RowActionsMenu triggerLabel={'Thao tác '+r.fullName} actions={[{label:'Xem chi tiết công nợ', icon:'visibility',onClick:()=>navigate(base+'/debts/'+r.farmerProfileId+'?tab=reports')}]}/></td>}
        </tr>)}</tbody></table></div>
        {!detail.length && <p>Không có dư nợ phù hợp.</p>}
        <Pagination {...pages} unitLabel="khách hàng"/>
      </Panel>
    </>}
    {ready && report==='collections' && <>
      <DebtReportSummary loading={false} metrics={[
        {title:'Tổng tiền đã thu',value:formatVnd(collected),subtitle:period},
        {title:'Số lần thu nợ',value:count,subtitle:'Số phiếu thu trong kỳ'},
        {title:'Trung bình mỗi lần thu',value:count?formatVnd(collected/count):'—',subtitle:'Số tiền trên mỗi phiếu'},
        {title:'Số khách hàng đã thu',value:entries?new Set(entries.map(r=>r.farmerProfileId)).size:'—',subtitle:'Mỗi khách chỉ tính một lần'}
      ]}/>
      <Panel title="Biến động thu hồi nợ">{series.length ? <ColumnChart data={series} ariaLabel="Biểu đồ tiền thu nợ"/> : <p>Chưa có khoản thu trong kỳ.</p>}</Panel>
      <Panel title="Chi tiết thu hồi nợ">
        <div className="overflow-x-auto"><table><thead><tr><th>{dimension}</th><th>Số lần thu</th><th>Số tiền đã thu</th></tr></thead>
        <tbody>{periods.paginated.map(r=><Fragment key={r.key}>
          <tr onClick={()=>entries && open(r.key)} className={entries?'cursor-pointer':''}><td>{entries?<button aria-expanded={expanded===r.key}>{expanded===r.key?'▾':'▸'} {r.name}</button>:r.name}</td><td>{r.count}</td><td className="text-emerald-700">{formatVnd(r.value)}</td></tr>
          {expanded===r.key && <tr><td colSpan={3}><table><thead><tr><th>Phiếu thu</th><th>Ngày thu</th><th>Khách hàng</th><th>Phương thức</th><th>Người xác nhận</th><th>Đã thu</th></tr></thead>
            <tbody>{r.receipts.map(p=><tr key={p.paymentNumber}><td>{p.paymentNumber}</td><td>{formatDay(p.day)}</td><td>{p.fullName}</td><td>{METHOD_LABEL[p.method]??p.method}</td><td>{p.staffName}</td><td>{formatVnd(p.amount)}</td></tr>)}</tbody></table></td></tr>}
        </Fragment>)}</tbody>
        <tfoot><tr><td>Tổng cộng</td><td>{count}</td><td>{formatVnd(collected)}</td></tr></tfoot></table></div>
        <Pagination {...periods} unitLabel="nhóm"/>
      </Panel>
    </>}
    {ready && report==='groups' && <>
      <DebtReportSummary loading={false} metrics={[
        {title:'Khách hàng đang nợ',value:sum('debtors'),subtitle:'Có dư nợ hiện tại'},
        {title:'Tổng hạn mức tín dụng',value:formatVnd(sum('limit')),subtitle:'Theo hồ sơ tín dụng',color:blue},
        {title:'Hạn mức đã sử dụng',value:pct(sum('used'),sum('limit')),subtitle:risk.some(r=>!r.members)?'Dư nợ trên tổng hạn mức':'Gồm nợ gốc và tín dụng đang giữ',color:blue},
        {title:'Khách gần hết hạn mức',value:risk.some(r=>!r.members)?'—':sum('near'),subtitle:'Từ 90% · hồ sơ đang hoạt động',color:'text-orange-600'}
      ]}/>
      <Panel title="So sánh dư nợ giữa các nhóm">
        <div className="flex items-center gap-2"><i style={{background:'#16804b'}}/>Trong hạn<i className="ml-4" style={{background:'#dc2626'}}/>Quá hạn</div>
        {risk.map(r=><div key={r.id}><div className="flex justify-between gap-2 mb-1"><span>{r.name}</span><strong>{formatVnd(r.balance)}</strong></div>
          <div className="dr-track"><span title={formatVnd(r.balance-r.late)} style={{width:width(r.balance-r.late,risk[0].balance),background:'#16804b'}}/><span title={formatVnd(r.late)} style={{width:width(r.late,risk[0].balance),background:'#dc2626'}}/></div></div>)}
        {!risk.length && <p>Không có nhóm phù hợp.</p>}
      </Panel>
      <Panel title="Mức độ rủi ro theo nhóm">
        <div className="overflow-x-auto"><table><thead><tr>{groupHeaders.map(h=><th key={h}>{h}</th>)}<th>Thao tác</th></tr></thead>
        <tbody>{groupPages.paginated.map(r=><Fragment key={r.id}><tr>
          <td>{r.name}</td><td>{r.members?.length ?? '—'}</td><td>{r.debtors}</td><td>{formatVnd(r.balance)}</td><td>{formatVnd(r.late)}</td>
          <td className={r.late ? 'font-bold text-red-600':''}>{pct(r.late,r.balance)}</td><td>{formatVnd(r.limit)}</td><td>{r.available==null?'—':formatVnd(r.available)}</td>
          <td>{pct(r.used,r.limit)}<div className="dr-track h-1.5!"><span style={{width:width(r.used,r.limit),background:r.used>r.limit?'#dc2626':r.used>=r.limit*.9?'#eab308':'#3b82f6'}}/></div></td>
          <td>{r.members && <RowActionsMenu triggerLabel={'Thao tác '+r.name} actions={[{label:expanded===r.id?'Ẩn danh sách':'Xem danh sách khách hàng',icon:'group',onClick:()=>open(r.id)}]}/>}</td>
        </tr>{expanded===r.id && <tr><td colSpan={10}><table><thead><tr><th>Khách hàng</th><th>Hạng tín dụng</th><th>Dư nợ</th><th>Quá hạn</th><th>Hạn mức</th></tr></thead>
          <tbody>{r.members?.map(m=><tr key={m.farmerProfileId}><td>{m.fullName}</td><td>{m.creditTier?.name ?? '—'}</td><td>{formatVnd(m.outstanding)}</td><td>{formatVnd(m.overdueAmount)}</td><td>{formatVnd(m.creditLimit)}</td></tr>)}</tbody></table></td></tr>}</Fragment>)}</tbody></table></div>
        <Pagination {...groupPages} unitLabel="nhóm"/>
      </Panel>
    </>}
    {report==='seasons' && has('DEBT.READ_DASHBOARD') && <DebtBySeasonSection revision={revision}/>}
  </div>
}
