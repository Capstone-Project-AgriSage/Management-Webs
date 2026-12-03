import RowActionsMenu from '@/components/ui/RowActionsMenu'
import ListToolbar from '@/components/ui/ListToolbar'
import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { LIST_PAGE_SIZE } from '@/utils/pagination';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useToast } from '@/context/ToastContext';
import { describeError } from '@/api/client';
import { stockApi, type MovementType, type StockMovementPage } from '@/api/stockApi';
import FilterSelect from '@/components/ui/FilterSelect'
import DateFilter from '@/components/ui/DateFilter'
import Pagination from '@/components/ui/Pagination'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import StatusBadge from '@/components/ui/StatusBadge'
import { formatDateTime } from '@/utils/units';
import { MOVEMENT_TYPE_BADGE_CLASS, MOVEMENT_TYPE_LABEL, MOVEMENT_TYPE_OPTIONS, MOVEMENT_STATUS_LABEL, movementReasonLabel } from './stockLabels';
import StockMovementDetail from './StockMovementDetail'
import StockMovementReferenceLink from './StockMovementReferenceLink'
import StockHistorySummary from './StockHistorySummary'

const PAGE_SIZE = LIST_PAGE_SIZE

const dateInputClassName =
  'h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 shadow-sm'

function badge(type: string) {
  return MOVEMENT_TYPE_BADGE_CLASS[type as MovementType] ?? 'bg-slate-100 text-slate-700'
}

export default function StockMovementsPage({ navigation }: { navigation: ReactNode }) {
  const { showToast } = useToast()
  const [params, setParams] = useSearchParams()
  const detailId = params.get('movementId')
  const receiptId = params.get('goodsReceiptId')

  const [type, setType] = useState('')
  const [search, setSearch] = useState('')
  const keyword = useDebouncedValue(search.trim().slice(0, 50))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState<StockMovementPage | null>(null)
  const [loading, setLoading] = useState(false)
  const request = useRef(0)

  const rangeInvalid = from !== '' && to !== '' && to < from

  const load = useCallback(async () => {
    const id = ++request.current
    if (rangeInvalid) { setLoading(false); setData(null); return }
    setLoading(true)
    try {
      const res = await stockApi.getMovements({
        type: (type || undefined) as MovementType | undefined,
        fromDate: from || undefined,
        toDate: to || undefined,
        movementNumber: keyword || undefined,
        goodsReceiptId: receiptId || undefined,
        page,
        pageSize: PAGE_SIZE,
      })
      if (id === request.current) setData(res)
    } catch (err) {
      if (id === request.current) {
        setData(null)
        showToast(describeError(err, 'Không tải được danh sách phiếu kho'), 'error')
      }
    } finally {
      if (id === request.current) setLoading(false)
    }
  }, [type, from, to, keyword, receiptId, page, rangeInvalid, showToast])

  useEffect(() => {
    load()
  }, [load])

  useRealtimeRefresh(['inventory'], load)

  const openDetail = (id: string | null) => {
    const next = new URLSearchParams(params)
    if (id) next.set('movementId', id)
    else next.delete('movementId')
    setParams(next, { replace: !id })
  }

  const items = data?.items ?? []

  return (
    <div className="flex min-w-0 flex-col gap-space-md">
      <StockHistorySummary label="Tổng hợp biến động kho" loading={loading} metrics={[
        { title: 'Phiếu kho', value: data?.totalCount },
        { title: 'Đã ghi sổ', value: data?.summary?.posted },
        { title: 'Đã đảo', value: data?.summary?.reversed },
        { title: 'Chưa ghi sổ', value: data?.summary?.unposted, note: 'Phiếu nháp và đã hủy theo bộ lọc' },
      ]} />
      {navigation}
      <ListToolbar search={{ value: search, onChange: value => { setSearch(value.slice(0, 50)); setPage(1) }, placeholder: 'Tìm theo mã phiếu kho…' }}
        onClear={() => {
          setSearch(''); setType(''); setFrom(''); setTo(''); setPage(1)
          if (receiptId) { const next = new URLSearchParams(params); next.delete('goodsReceiptId'); setParams(next) }
        }}>
          <FilterSelect
            label="Loại phiếu kho"
            value={type}
            onChange={(v) => {
              setType(v)
              setPage(1)
            }}
            className="relative min-w-[200px]"
            options={[{ value: '', label: 'Tất cả loại' }, ...MOVEMENT_TYPE_OPTIONS]}
          />
          <DateFilter
            label="Từ ngày"
            id="mv-from"
            className={dateInputClassName}
            value={from}
            max={to || undefined}
            onChange={(e) => {
              setFrom(e.target.value)
              setPage(1)
            }}
          />
          <DateFilter
            label="Đến ngày"
            id="mv-to"
            className={dateInputClassName}
            value={to}
            min={from || undefined}
            onChange={(e) => {
              setTo(e.target.value)
              setPage(1)
            }}
          />
      </ListToolbar>

      {rangeInvalid ? (
        <p className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2" role="alert">
          Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.
        </p>
      ) : null}

      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
              <tr>
                <th className="py-3 px-4 font-medium">Mã phiếu kho</th>
                <th className="py-3 px-3 font-medium">Loại</th>
                <th className="py-3 px-3 font-medium">Thời điểm</th>
                <th className="py-3 px-3 font-medium">Chứng từ gốc</th>
                <th className="py-3 px-3 font-medium">Người thực hiện</th>
                <th className="py-3 px-3 font-medium text-center">Số dòng</th>
                <th className="py-3 px-4 font-medium text-center">Trạng thái</th>
              <th scope="col" className="py-3 px-4 w-16 text-right font-medium">Thao tác</th>
                </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 text-sm">
              {loading && items.length === 0 ? (
                <EmptyTableRow colSpan={8} message="Đang tải phiếu kho..." className="text-slate-500 animate-pulse" />
              ) : items.length === 0 ? (
                <EmptyTableRow colSpan={8} message="Không có phiếu kho phù hợp." />
              ) : (
                items.map((m) => (
                  <tr
                    key={m.id}
                    className="transition-colors hover:bg-surface-container-low"
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold"><button type="button" className="text-primary hover:underline" onClick={() => openDetail(m.id)}>{m.movementNumber}</button></td>
                    <td className="py-3 px-3">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide whitespace-nowrap ${badge(m.movementType)}`}>
                        {MOVEMENT_TYPE_LABEL[m.movementType] ?? m.movementType}
                      </span>
                      {m.reasonCode && <p className="mt-1 text-xs text-on-surface-variant">{movementReasonLabel(m.reasonCode)}</p>}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">{formatDateTime(m.postedAt ?? m.occurredAt)}</td>
                    <td className="py-3 px-3"><StockMovementReferenceLink reference={m.reference} /></td>
                    <td className="py-3 px-3">{m.operatorName ?? '—'}</td>
                    <td className="py-3 px-3 text-center tabular-nums">{m.itemCount}</td>
                    <td className="py-3 px-4 text-center">
                      <StatusBadge size="xs" label={MOVEMENT_STATUS_LABEL[m.status]}
                        className={m.status === 'POSTED' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : ''} />
                    </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap"><RowActionsMenu triggerLabel={`Thao tác phiếu kho ${m.movementNumber}`} actions={[{ label: 'Xem chi tiết', icon: 'visibility', onClick: () => openDetail(m.id) }]} /></td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          totalPages={data?.totalPages ?? 1}
          startIndex={(page - 1) * PAGE_SIZE}
          endIndex={Math.min(page * PAGE_SIZE, data?.totalCount ?? 0)}
          totalCount={data?.totalCount ?? 0}
          unitLabel="phiếu kho"
          goPrev={() => setPage(Math.max(1, page - 1))}
          goNext={() => setPage(Math.min(data?.totalPages ?? 1, page + 1))}
          setPage={setPage}
        />
      </div>

      {detailId && <StockMovementDetail id={detailId} onClose={() => openDetail(null)} onMovement={openDetail} />}
    </div>
  )
}
