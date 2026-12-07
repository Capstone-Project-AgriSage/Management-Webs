import type {GoodsReceiptListItem} from '@/api/goodsReceiptsApi'
import StatusBadge from '@/components/ui/StatusBadge'
import {formatQtyUnit} from '@/utils/units'
import {RECEIPT_STATUS_BADGE_CLASS, RECEIPT_STATUS_LABEL} from './receiptLabels'

export default function ReceiptProgressStatus({receipt}: {receipt: GoodsReceiptListItem}) {
  const pending = receipt.pendingRejected?.filter(line => line.quantity > 0) ?? []
  const remaining = receipt.replacementRemaining?.filter(line => line.quantity > 0) ?? []
  return <div className="flex flex-col items-center gap-1">
    <StatusBadge size="xs" label={RECEIPT_STATUS_LABEL[receipt.status]} className={RECEIPT_STATUS_BADGE_CLASS[receipt.status]} />
    {receipt.status === 'CONFIRMED' && <>
      {pending.length > 0 && <p className="text-xs font-medium text-amber-700">Chờ xử lý {pending.map(line => formatQtyUnit(line.quantity, line.unitCode)).join(' + ')}</p>}
      {receipt.replacementStatus && <p className={'text-xs font-medium ' + (receipt.replacementStatus === 'COMPLETED' ? 'text-emerald-700' : 'text-amber-700')}>
        {receipt.replacementStatus === 'COMPLETED' ? 'Đã giao bù' : `Phải giao bù${remaining.length ? ' ' + remaining.map(line => formatQtyUnit(line.quantity, line.unitCode)).join(' + ') : ''}`}
      </p>}
    </>}
  </div>
}
