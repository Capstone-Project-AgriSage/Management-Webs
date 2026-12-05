import { useEffect, useState } from 'react'
import { describeError } from '@/api/client'
import { stockApi, type MovementType, type StockMovement } from '@/api/stockApi'
import DetailModal from '@/components/ui/DetailModal'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import ModalLayout from '@/components/ui/ModalLayout'
import { formatVnd } from '@/utils/money'
import { formatDate, formatDateTime, unitLabel } from '@/utils/units'
import StockMovementReferenceLink from './StockMovementReferenceLink'
import { MOVEMENT_STATUS_LABEL, MOVEMENT_TYPE_LABEL, movementReasonLabel } from './stockLabels'

export default function StockMovementDetail({ id, onClose, onMovement }: {
  id: string; onClose: () => void; onMovement: (id: string) => void
}) {
  const [result, setResult] = useState<{ id: string; data?: StockMovement; error?: string } | null>(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    stockApi.getMovement(id, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ id, data })
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ id, error: describeError(error, 'Không tải được phiếu kho.') })
    })
    return () => controller.abort()
  }, [id, retry])
  const detail = result?.id === id ? result.data : undefined
  const error = result?.id === id ? result.error : undefined
  return <DetailModal open onClose={onClose} widthClassName="max-w-4xl">
    <ModalLayout header={<div>
      <h3 className="text-lg font-semibold">{detail ? `Phiếu kho ${detail.movementNumber}` : 'Chi tiết phiếu kho'}</h3>
      {detail && <p className="text-sm text-on-surface-variant">
        {MOVEMENT_TYPE_LABEL[detail.movementType as MovementType] ?? 'Giao dịch kho'} · {MOVEMENT_STATUS_LABEL[detail.status] ?? 'Chưa xác định'}
      </p>}
    </div>} bodyClassName="space-y-4">
      {error ? <p role="alert" className="text-sm text-rose-700">{error}{' '}
        <button type="button" className="underline" onClick={() => { setResult(null); setRetry(n => n + 1) }}>Thử lại</button>
      </p> : !detail ? <p role="status" className="text-sm text-on-surface-variant">Đang tải phiếu kho…</p> : <>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-on-surface-variant">Thời điểm giao dịch</dt><dd>{formatDateTime(detail.occurredAt)}</dd></div>
          <div><dt className="text-on-surface-variant">Ghi sổ lúc</dt><dd>{formatDateTime(detail.postedAt)}</dd></div>
          <div><dt className="text-on-surface-variant">Người thực hiện</dt><dd>{detail.operatorName ?? '—'}</dd></div>
          <div><dt className="text-on-surface-variant">Chứng từ gốc</dt><dd><StockMovementReferenceLink reference={detail.reference} onMovement={onMovement} /></dd></div>
          {detail.reasonCode && <div><dt className="text-on-surface-variant">Lý do</dt><dd>{movementReasonLabel(detail.reasonCode)}</dd></div>}
          {detail.reason && <div className="sm:col-span-2"><dt className="text-on-surface-variant">Ghi chú</dt><dd className="whitespace-pre-line">{detail.reason}</dd></div>}
        </dl>
        <div className="overflow-x-auto rounded-xl border border-outline-variant">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-container-low text-xs text-on-surface-variant"><tr>
              {['Sản phẩm', 'Lô', 'Đơn vị', 'Tồn trước', 'Biến động', 'Tồn sau', 'Đơn giá vốn', 'Thành tiền'].map((label, index) =>
                <th key={label} scope="col" className={`whitespace-nowrap px-3 py-3 ${index > 2 ? 'text-right' : ''}`}>{label}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-outline-variant/50">{detail.items.map(item => <tr key={item.id}>
              <td className="px-3 py-3"><strong>{item.productName}</strong><div className="text-xs text-on-surface-variant">{item.sku}</div><PackagingDescription packaging={item.displayPackaging} baseUnit={item.baseUnit ?? ''} /></td>
              <td className="whitespace-nowrap px-3 py-3">{item.lotNumber ?? '—'}{item.expiryDate && <div className="text-xs text-on-surface-variant">HSD {formatDate(item.expiryDate)}</div>}</td>
              <td className="whitespace-nowrap px-3 py-3">{unitLabel(item.baseUnit) || '—'}</td>
              <td className="px-3 py-3 text-right"><QuantityDisplay value={item.quantityOnHandBefore} baseUnit={item.baseUnit ?? ''} packaging={item.displayPackaging} intent="equivalent" /></td>
              <td className={`px-3 py-3 text-right font-semibold tabular-nums ${item.quantityDeltaBase < 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                <QuantityDisplay value={item.quantityDeltaBase} baseUnit={item.baseUnit ?? ''} packaging={item.displayPackaging} intent="equivalent" signed />
              </td>
              <td className="px-3 py-3 text-right"><QuantityDisplay value={item.quantityOnHandAfter} baseUnit={item.baseUnit ?? ''} packaging={item.displayPackaging} intent="equivalent" /></td>
              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatVnd(item.unitCostSnapshot)}</td>
              <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatVnd(item.totalCostSnapshot)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </ModalLayout>
  </DetailModal>
}
