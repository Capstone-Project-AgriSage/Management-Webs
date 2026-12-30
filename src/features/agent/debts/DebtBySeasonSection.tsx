import { useCallback, useState, Fragment } from 'react'
import { Choice, Panel, ReportTools } from './ReportTools'
import StatusBadge from '@/components/ui/StatusBadge'
import { debtApi } from '@/api/debtApi'
import { reportsApi, type DebtBySeasonItem } from '@/api/reportsApi'
import { useReportData } from '@/features/agent/reports/useReportData'
import DebtReportSummary from './DebtReportSummary'
import { formatDay, todayVn } from '@/utils/creditLabels'
import { formatVnd } from '@/utils/money'
import { SEASON_STATUS } from '@/features/crop-seasons/seasonRules'

// FE_GUIDE_FLOW_3 §3.1 mục 8. Each season has two blocks: debt that ARISE in it (origin, never changes) and debt being
// COLLECTED in it now (moves with rollovers). They answer different questions and are never merged into one "season".

function Line({ label, value, strong, sign }: { label: string; value: number; strong?: boolean; sign?: '+' | '−' | '=' }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1 text-sm ${strong ? 'border-t border-slate-200 pt-2 font-semibold text-slate-900' : 'text-slate-700'}`}>
      <dt>{sign && <span className="mr-1.5 inline-block w-3 text-slate-400" aria-hidden>{sign}</span>}{label}</dt>
      <dd className="tabular-nums">{formatVnd(value)}</dd>
    </div>
  )
}

function SeasonCard({ item }: { item: DebtBySeasonItem }) {
  const { origin, collection } = item
  const meta = SEASON_STATUS[item.status]
  return (
    <article className="py-4" aria-label={`Nợ theo vụ ${item.season.name}`}>
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold text-slate-900">{item.season.name} <span className="ml-1 font-mono text-xs font-normal text-slate-500">{item.season.code}</span></h4>
          <p className="text-xs text-slate-500">Thu hoạch từ {formatDay(item.harvestStart)} · hạn trả {formatDay(item.paymentDueDate)}</p>
        </div>
        <StatusBadge label={meta?.label ?? item.status} className={meta?.className} />
      </header>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section>
          <h5 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Theo vụ phát sinh</h5>
          <dl>
            <Line label="Nợ phát sinh" value={origin.originatedAmount} />
            <Line label="Lãi đã cộng" value={origin.interestAmount ?? 0} sign="+" />
            <Line label="Đã thu" value={origin.collectedAmount} sign="−" />
            <Line label="Trả hàng" value={origin.returnedAmount} sign="−" />
            <Line label="Đã giảm" value={origin.reducedAmount} sign="−" />
            <Line label="Đã xóa" value={origin.cancelledAmount} sign="−" />
            <Line label="Còn nợ" value={origin.outstandingAmount} sign="=" strong />
          </dl>
          <p className="mt-1 text-xs text-slate-500">
            {origin.entryCount} khoản · {origin.customerCount} khách
            {origin.carriedOverAmount > 0 && <> · trong số còn nợ, <strong className="text-slate-700">{formatVnd(origin.carriedOverAmount)}</strong> đã chuyển sang vụ sau</>}
          </p>
        </section>
        <section>
          <h5 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Theo vụ đang thu</h5>
          <dl>
            <Line label="Nợ còn lại theo vụ phát sinh" value={origin.outstandingAmount} />
            <Line label="Chuyển sang vụ sau" value={origin.carriedOverAmount} sign="−" />
            <Line label="Nợ chuyển đến từ vụ khác" value={collection.carriedInAmount} sign="+" />
            <Line label="Còn phải thu trong vụ" value={collection.toCollectAmount} strong />
          </dl>
          <p className="mt-1 text-xs text-slate-500">{collection.openEntryCount} khoản đang thu</p>
        </section>
      </div>
      {item.isFrozen && <p className="mt-3 text-xs text-slate-500">Số liệu chốt khi đóng vụ{item.closedAt ? ` ngày ${formatDay(item.closedAt)}` : ''}; không đổi sau đó.</p>}
    </article>
  )
}

export default function DebtBySeasonSection({ revision = 0 }: { revision?: number }) {
  const [status, setStatus] = useState('')
  const [season, setSeason] = useState('')
  const [expanded, setExpanded] = useState('')
  const [year, setYear] = useState('')
  const load = useCallback(async (signal: AbortSignal) => {
    void revision
    const [first, dashboard] = await Promise.all([
      reportsApi.getDebtBySeason({ page: 1, pageSize: 100 }, signal),
      debtApi.getDashboard(signal),
    ])
    const allItems = [...first.items]
    for (let page = 2; page <= Math.ceil(first.totalCount / first.pageSize); page++) {
      const next = await reportsApi.getDebtBySeason({ page, pageSize: first.pageSize }, signal)
      allItems.push(...next.items)
    }
    const balances = dashboard.seasonBalances
    const rows = new Map(balances?.map(b => [b.seasonId, b]))
    const ids = new Set(allItems.map(i => i.season.id))
    if (ids.size !== allItems.length || ids.size < first.totalCount ||
        balances?.some(b => b.seasonId && !ids.has(b.seasonId)))
      throw new Error('Dữ liệu vụ mùa đã thay đổi. Vui lòng tải lại báo cáo.')
    const items = allItems.map(i => {
      const row = rows.get(i.season.id)
      if (!balances || i.isFrozen) return i
      return { ...i, collection: { ...i.collection, toCollectAmount: row?.amount ?? 0, openEntryCount: row?.entryCount ?? 0 } }
    })
    const outside = balances ? rows.get(null)?.amount ?? 0 : dashboard.totalOutstandingDebt -
      items.reduce((s, i) => s + (i.isFrozen ? 0 : i.collection.toCollectAmount), 0)
    if (outside < 0 || outside + items.reduce((s, i) => s + (i.isFrozen ? 0 : i.collection.toCollectAmount), 0) !== dashboard.totalOutstandingDebt)
      throw new Error('Tổng nợ theo vụ chưa khớp. Vui lòng tải lại báo cáo.')
    return { allItems: items, outside }
  }, [revision])
  const { data, loading, error, refresh } = useReportData(load)
  const all = data?.allItems ?? []
  const years = [...new Set(all.map(i => i.harvestStart.slice(0,4)))].sort().reverse()
  const items = all.filter(i => (!year || i.harvestStart.startsWith(year)) && (!status || i.status === status) && (!season || i.season.id === season))
  const amount = (i: DebtBySeasonItem) => i.isFrozen ? 0 : i.collection.toCollectAmount
  const live = items.filter(i => amount(i)>0).sort((a,b) => amount(b)-amount(a))
  const outside = data?.outside ?? 0
  const includeOutside = !year && !status && !season
  const total = live.reduce((s,i) => s+amount(i),0) + (includeOutside ? outside : 0)
  const colors = ['#16804b','#3b82f6','#eab308','#0f766e','#6366f1','#f97316']
  const parts = live.map((i,n) => ({name:i.season.name,value:amount(i),color:colors[n%colors.length]}))
  if (includeOutside && outside) parts.push({name:'Ngoài vụ', value:outside, color:'#94a3b8'})
  const headers = ['Vụ mùa','Trạng thái','Nợ phát sinh','Đã thu','Còn phải thu','Lãi đã cộng','Trả hàng','Đã giảm','Đã xóa','Còn nợ gốc vụ và lãi','Chuyển đi','Chuyển đến','Số liệu']
  return <>
    <ReportTools loading={loading} name={'Công nợ theo vụ '+todayVn()} refresh={refresh}
      reset={()=>{setYear('');setStatus('');setSeason('');setExpanded('')}}
      rows={[headers,...items.map(({season,status,origin:o,collection:c,isFrozen})=>[season.name,SEASON_STATUS[status]?.label ?? status,
        o.originatedAmount,o.collectedAmount,c.toCollectAmount,o.interestAmount??0,o.returnedAmount,o.reducedAmount,o.cancelledAmount,
        o.outstandingAmount,o.carriedOverAmount,c.carriedInAmount,isFrozen?'Đã chốt':'Hiện tại']),
        ...(data && includeOutside ? [['Ngoài vụ','','','',outside]]:[])]}>
      <Choice title="Năm thu hoạch" value={year} change={setYear} options={[['','Tất cả các năm'],...years.map((y):[string,string]=>[y,y])]}/>
      <Choice title="Vụ mùa" value={season} change={setSeason} options={[['','Tất cả vụ mùa'],...all.map((i):[string,string]=>[i.season.id,i.season.name])]}/>
      <Choice title="Trạng thái" value={status} change={setStatus} options={[['','Tất cả trạng thái'],...Object.entries(SEASON_STATUS).map(([id,s]):[string,string]=>[id,s.label])]}/>
    </ReportTools>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {loading && <p role="status">Đang tải báo cáo…</p>}
    {data && <>
      <DebtReportSummary loading={false} metrics={[
        {title:'Tổng còn phải thu',value:formatVnd(total),subtitle:includeOutside?'Hiện tại, gồm nợ ngoài vụ':'Theo bộ lọc, loại trừ số đã chốt'},
        ...[0,1].map(n=>({title:live[n]?.season.name ?? ('Vụ thứ '+(n+1)),value:live[n]?formatVnd(amount(live[n])):'—',subtitle:'Xếp theo số còn phải thu'})),
        {title:'Nợ ngoài vụ',value:includeOutside?formatVnd(outside):'—',subtitle:includeOutside?'Chưa phân bổ vào vụ':'Ngoài phạm vi bộ lọc'}
      ]}/>
      <Panel title="Phân bổ nợ phải thu theo vụ mùa">
        {total>0 ? <>
          <div className="dr-track h-9!">{parts.map((p,i)=><span key={i} style={{background:p.color,width:p.value/total*100+'%',color:'#fff'}} title={p.name+' · '+formatVnd(p.value)}>
            {p.value/total>=.14 && (p.value/total).toLocaleString('vi-VN',{style:'percent',maximumFractionDigits:1})}</span>)}</div>
          <div className="flex flex-wrap gap-4">{parts.map((p,i)=><span className="flex items-center gap-2" key={i}><i style={{background:p.color}}/>{p.name} · {(p.value/total).toLocaleString('vi-VN',{style:'percent',maximumFractionDigits:1})}</span>)}</div>
        </> : <p>Không có khoản đang thu trong phạm vi này.</p>}
      </Panel>
      <Panel title="Tổng hợp công nợ theo vụ">
        <p className="text-sm text-slate-500">Nợ phát sinh và đã thu tính theo vụ gốc. Còn phải thu tính theo vụ đang thu sau chuyển vụ. Số đã chốt chỉ dùng để đối chiếu.</p>
        <div className="overflow-x-auto"><table><thead><tr><th>Vụ mùa</th><th>Nợ phát sinh</th><th>Đã thu</th><th>Còn phải thu</th></tr></thead>
          <tbody>{items.map(i=><Fragment key={i.season.id}>
            <tr className="cursor-pointer" onClick={()=>setExpanded(expanded===i.season.id?'':i.season.id)}>
              <td><button aria-expanded={expanded===i.season.id}>{expanded===i.season.id?'▾':'▸'} {i.season.name}</button>
                <small>{SEASON_STATUS[i.status]?.label ?? i.status}{i.isFrozen?' · Số đã chốt':''}</small></td>
              <td>{formatVnd(i.origin.originatedAmount)}</td><td>{formatVnd(i.origin.collectedAmount)}</td>
              <td className={i.isFrozen?'text-slate-500':'font-semibold text-emerald-700'}>{formatVnd(i.collection.toCollectAmount)}</td>
            </tr>
            {expanded===i.season.id && <tr><td colSpan={4}><SeasonCard item={i}/></td></tr>}
          </Fragment>)}
          {includeOutside && <tr><td>Ngoài vụ</td><td>—</td><td>—</td><td>{formatVnd(outside)}</td></tr>}</tbody>
        </table></div>
        {!items.length && <p>Không có vụ mùa phù hợp.</p>}
      </Panel>
    </>}
  </>
}
