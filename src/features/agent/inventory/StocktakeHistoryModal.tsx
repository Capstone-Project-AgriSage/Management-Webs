import { useCallback, useState } from 'react'
import { stocktakeApi, type StocktakeItem } from '@/api/stocktakeApi'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import ServerPagination from '@/components/ui/ServerPagination'
import { useReportData } from '@/features/agent/reports/useReportData'
import { formatDateTime, formatQty } from '@/utils/units'

const labels: Record<string, string> = {
  STOCKTAKE_CREATED: 'Tạo phiếu', STOCKTAKE_STARTED: 'Bắt đầu đếm', STOCKTAKE_COUNTS_RECORDED: 'Lưu số đếm',
  STOCKTAKE_SUBMITTED: 'Gửi duyệt', STOCKTAKE_RECOUNT_REQUIRED: 'Yêu cầu đếm lại', STOCKTAKE_COMPLETED: 'Phê duyệt',
  STOCKTAKE_CANCELLED: 'Hủy phiếu', STOCKTAKE_LOT_ADDED: 'Thêm lô', STOCKTAKE_LOT_DISCOVERED: 'Khai báo lô mới',
  STOCKTAKE_LOTS_REFRESHED: 'Nạp lô phát sinh', STOCKTAKE_SNAPSHOTS_REFRESHED: 'Cập nhật snapshot',
}

function countRows(json: string | null) {
  if (!json) return []
  try {
    const event = JSON.parse(json)
    return (Array.isArray(event) ? event : event.counts ?? event.quantities ?? [])
      .filter((row: object) => row && typeof row === 'object') as {
        itemId?: string; inventoryLotId?: string; countedQuantity?: number; quantityOnHand?: number; note?: string
      }[]
  } catch {
    return []
  }
}

export default function StocktakeHistoryModal({ id, items, onClose }: { id: string; items: StocktakeItem[]; onClose: () => void }) {
  const [page, setPage] = useState(1)
  const load = useCallback((signal: AbortSignal) => stocktakeApi.history(id, page, signal), [id, page])
  const { data, loading, error, refresh } = useReportData(load)
  return <DetailModal open onClose={onClose} widthClassName="max-w-3xl">
    <ModalLayout header={<h3 className="text-lg font-semibold">Lịch sử kiểm đếm</h3>}>
      {error && <p role="alert" className="text-rose-700">{error} <button onClick={refresh}>Thử lại</button></p>}
      {loading ? <p role="status">Đang tải lịch sử…</p> : !data?.items.length && !error ? <p>Chưa có lịch sử.</p> : null}
      <ol className="divide-y divide-outline-variant">
        {data?.items.map(event => {
          const counts = countRows(event.action === 'STOCKTAKE_RECOUNT_REQUIRED' ? event.before : event.after)
          return <li key={event.id} className="space-y-1 py-3">
            <p className="font-medium">{labels[event.action] ?? event.action}</p>
            <p className="text-sm text-on-surface-variant">{formatDateTime(event.occurredAt)} · {event.actor ?? 'Hệ thống'}</p>
            {event.reason && <p className="text-sm">{event.reason}</p>}
            {counts.length > 0 && <details className="text-sm"><summary>Chi tiết {counts.length} dòng</summary>
              <ul className="ml-4 list-disc">{counts.map((row, index) => {
                const item = items.find(entry => entry.id === row.itemId || entry.inventoryLotId === row.inventoryLotId)
                const count = row.countedQuantity ?? row.quantityOnHand
                return <li key={index}>{item ? `${item.productName} · ${item.lotNumber ?? item.sku}` : 'Dòng kiểm kê'}
                  {typeof count === 'number' ? ` · ${formatQty(count)}` : ' · Chưa đếm'}{row.note ? ` · ${row.note}` : ''}</li>
              })}</ul>
            </details>}
          </li>
        })}
      </ol>
      <ServerPagination page={page} pageSize={10} totalCount={data?.totalCount ?? 0} totalPages={data?.totalPages ?? 0}
        onPageChange={setPage} unitLabel="thao tác" />
    </ModalLayout>
  </DetailModal>
}
