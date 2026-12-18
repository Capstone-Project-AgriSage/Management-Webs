import {useCallback, useEffect, useRef, useState} from 'react'
import {Link} from 'react-router-dom'
import {ApiError, describeError} from '@/api/client'
import {goodsReceiptsApi, type ReceiptReturn, type ReceiptReturnLine, type ReceiptReturnsPage, type ReturnProgress} from '@/api/goodsReceiptsApi'
import {usePermission} from '@/context/PermissionContext'
import {useDebouncedValue} from '@/hooks/useDebouncedValue'
import {useBusinessDataRefresh} from '@/hooks/useBusinessDataRefresh'
import ListToolbar from '@/components/ui/ListToolbar'
import SectionTabs from '@/components/ui/SectionTabs'
import StatusBadge from '@/components/ui/StatusBadge'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import Pagination from '@/components/ui/Pagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import {formatDate, formatQtyUnit} from '@/utils/units'
import {RECEIPTS_BASE, RETURN_PROGRESS_LABEL} from './receiptLabels'
import ReceiptReplacementModal from './ReceiptReplacementModal'

function returnQuantity(lines: ReceiptReturnLine[], select: (line: ReceiptReturnLine) => number) {
  const totals = new Map<string, number>()
  for (const line of lines) totals.set(line.unitCode, (totals.get(line.unitCode) ?? 0) + select(line) / line.conversionToBase)
  return [...totals].filter(([, value]) => value !== 0).map(([unit, value]) => formatQtyUnit(value, unit)).join(' + ') || '0'
}

export default function ReceiptReturnsTab({onChanged}: {onChanged: () => void}) {
  const {has} = usePermission()
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search)
  const [status, setStatus] = useState<ReturnProgress | ''>('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<ReceiptReturnsPage | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<ReceiptReturn | null>(null)
  const generation = useRef(0)
  const load = useCallback(async () => {
    const id = ++generation.current
    setLoading(true); setError('')
    try {
      const result = await goodsReceiptsApi.returns({search: term.trim() || undefined, status: status || undefined, page, pageSize: 10})
      if (id === generation.current) setData(result)
    } catch (problem) {
      if (id === generation.current) {
        setData(null)
        setError(problem instanceof ApiError && problem.status === 404
          ? 'Chức năng Trả hàng & Giao bù chưa có trên máy chủ hiện tại. Vui lòng cập nhật và khởi động lại máy chủ rồi thử lại.'
          : describeError(problem, 'Không tải được danh sách trả hàng và giao bù'))
      }
    } finally {if (id === generation.current) setLoading(false)}
  }, [term, status, page])
  useEffect(() => {
    let active = true
    queueMicrotask(() => {if (active) void load()})
    return () => {active = false}
  }, [load])
  useBusinessDataRefresh(load, ['inventory', 'notifications'])
  const rows = data?.data.items ?? []
  const summary = data?.summary
  return <div className="space-y-4">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Tổng quan giao bù">
      {([['Chờ giao bù', summary?.waiting], ['Giao bù một phần', summary?.partial], ['Hoàn thành', summary?.completed]] as const).map(([label, count]) =>
        <div key={label} className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4"><p className="text-sm text-on-surface-variant">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{count ?? '—'}</p></div>)}
    </div>
    <ListToolbar search={{value: search, onChange: value => {setSearch(value); setPage(1)}, placeholder: 'Tìm mã phiếu trả, phiếu nhập hoặc nhà cung cấp...'}}
      onClear={() => {setSearch(''); setStatus(''); setPage(1)}} />
    <SectionTabs label="Tiến độ giao bù" active={status} onChange={value => {setStatus(value); setPage(1)}}
      items={[{id: '', label: 'Tất cả'}, {id: 'WAITING', label: 'Chờ giao bù'}, {id: 'PARTIAL', label: 'Giao bù một phần'}, {id: 'COMPLETED', label: 'Hoàn thành'}, {id: 'RETURNED', label: 'Không giao bù'}]} />
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}<button className="ml-3 underline" onClick={() => void load()}>Thử lại</button></p>}
    <div className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
      <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm" aria-label="Trả hàng và giao bù">
        <thead className="border-b border-outline-variant bg-surface-container-low text-xs text-on-surface-variant"><tr>
          {['Phiếu trả / Phiếu nhập', 'Nhà cung cấp', 'Yêu cầu', 'Đã giao', 'Còn thiếu', 'Trạng thái', 'Thao tác'].map(label => <th key={label} className={'px-4 py-3 font-medium ' + (['Yêu cầu', 'Đã giao', 'Còn thiếu', 'Thao tác'].includes(label) ? 'text-right' : '')}>{label}</th>)}
        </tr></thead>
        <tbody className="divide-y divide-outline-variant/50">
          {loading ? <EmptyTableRow colSpan={7} message="Đang tải..." /> : error ? <EmptyTableRow colSpan={7} message="Chưa tải được dữ liệu trả hàng và giao bù." /> : !rows.length ? <EmptyTableRow colSpan={7} message="Chưa có phiếu trả hàng phù hợp." /> : rows.map(row => <tr key={row.id}>
            <td className="px-4 py-3"><button className="font-mono text-xs font-semibold hover:underline" onClick={() => setSelected(row)}>{row.returnNumber}</button>
              <Link to={`${RECEIPTS_BASE}/${row.receiptId}`} className="mt-1 block font-mono text-xs text-on-surface-variant hover:underline">{row.receiptNumber}</Link>
              <p className="mt-1 text-xs text-on-surface-variant">{row.source === 'REJECTED_GOODS' ? 'Hàng lỗi khi nhập' : 'Hàng đã nhập kho'}</p></td>
            <td className="max-w-64 px-4 py-3">{row.supplierName}{row.expectedOn && <p className="mt-1 text-xs text-on-surface-variant">Dự kiến {formatDate(row.expectedOn)}</p>}</td>
            <td className="px-4 py-3 text-right tabular-nums">{row.resolution === 'REPLACEMENT' ? returnQuantity(row.lines, line => line.requestedBaseQuantity) : <><p>{returnQuantity(row.lines, line => line.returnedBaseQuantity)}</p><p className="text-xs text-on-surface-variant">Trả, không giao bù</p></>}</td>
            <td className="px-4 py-3 text-right tabular-nums">{row.resolution === 'REPLACEMENT' ? returnQuantity(row.lines, line => line.deliveredBaseQuantity) : '—'}</td>
            <td className={'px-4 py-3 text-right font-semibold tabular-nums ' + (row.status === 'COMPLETED' ? 'text-emerald-700' : 'text-amber-700')}>{row.resolution === 'REPLACEMENT' ? returnQuantity(row.lines, line => line.remainingBaseQuantity) : '—'}</td>
            <td className="px-4 py-3"><StatusBadge size="xs" label={RETURN_PROGRESS_LABEL[row.status]} /></td>
            <td className="px-4 py-3 text-right"><RowActionsMenu triggerLabel={`Thao tác ${row.returnNumber}`} actions={[{label: 'Xem chi tiết', icon: 'visibility', onClick: () => setSelected(row)},
              ...(has('GOODS_RECEIPTS.CREATE') && ['WAITING', 'PARTIAL'].includes(row.status) ? [{label: 'Tạo phiếu nhập giao bù', icon: 'add', onClick: () => setSelected(row)}] : [])]} /></td>
          </tr>)}
        </tbody>
      </table></div>
      <Pagination page={page} totalPages={data?.data.totalPages ?? 1} startIndex={(page - 1) * 10} endIndex={Math.min(page * 10, data?.data.totalCount ?? 0)}
        totalCount={data?.data.totalCount ?? 0} unitLabel="phiếu trả" setPage={setPage} goPrev={() => setPage(value => Math.max(1, value - 1))} goNext={() => setPage(value => Math.min(data?.data.totalPages ?? 1, value + 1))} />
    </div>
    {selected && <ReceiptReplacementModal item={selected} onClose={() => {setSelected(null); onChanged()}} />}
  </div>
}
