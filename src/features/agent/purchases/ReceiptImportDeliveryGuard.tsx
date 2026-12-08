import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { ReceiptImportPreview, ReceiptImportPreviousReceipt } from '@/api/goodsReceiptsApi'
import PermissionAction from '@/components/auth/PermissionAction'
import StatusBadge from '@/components/ui/StatusBadge'
import { formatQty } from '@/utils/units'
import { RECEIPTS_BASE, RECEIPT_STATUS_LABEL } from './receiptLabels'

const button = 'rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium disabled:opacity-50'

function PreviousReceipt({ receipt }: { receipt: ReceiptImportPreviousReceipt }) {
  return <div className="space-y-2">
    <p>Phiếu nhập trước: <strong>{receipt.receiptNumber}</strong> · <StatusBadge size="xs" label={RECEIPT_STATUS_LABEL[receipt.status] ?? receipt.status} /></p>
    <ul>{receipt.lines.map((line, index) => <li key={index}>{line.productName}: <strong>{formatQty(line.acceptedQuantity)} {line.unitName}</strong> hàng đạt</li>)}</ul>
    <PermissionAction codes={['GOODS_RECEIPTS.READ']}><Link to={RECEIPTS_BASE + '/' + receipt.id} className="inline-block font-semibold underline">Xem phiếu cũ</Link></PermissionAction>
  </div>
}

export default function ReceiptImportDeliveryGuard({ preview, busy, cancelUrl, confirmed, reason, onApplyReference, onReferenceChange, onConfirm, onReason }: {
  preview: ReceiptImportPreview; busy: boolean; cancelUrl: string; confirmed: boolean; reason: string
  onApplyReference: (value: string) => void; onReferenceChange: (dirty: boolean) => void
  onConfirm: (value: boolean) => void; onReason: (value: string) => void
}) {
  const [reference, setReference] = useState(preview.header?.supplierDeliveryReference ?? '')
  const noDocument = !preview.header?.supplierDeliveryReference?.trim()
  const duplicate = preview.duplicateDeliveryReceipt
  return <section className="space-y-3 rounded-xl border border-outline-variant p-4" aria-label="Chứng từ đợt giao hàng">
    {duplicate && <div role="alert" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      <h3 className="font-semibold">Chứng từ giao hàng đã được sử dụng</h3>
      <p>Mã chứng từ <strong>{preview.header?.supplierDeliveryReference}</strong> đã có trên phiếu nhập trước. Nếu đây là đợt giao mới, cập nhật chứng từ đúng với đợt hiện tại.</p>
      <PreviousReceipt receipt={duplicate} />
      <Link to={cancelUrl} aria-disabled={busy} onClick={event => { if (busy) event.preventDefault() }} className="inline-block underline">Hủy</Link>
    </div>}
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-52 flex-1 text-sm font-medium">Mã chứng từ giao hàng
        <input aria-label="Mã chứng từ giao hàng" type="text" maxLength={100} value={reference} disabled={busy}
          onChange={event => { setReference(event.target.value); onReferenceChange(event.target.value.trim() !== (preview.header?.supplierDeliveryReference?.trim() ?? '')) }} className="mt-1 block w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2" />
      </label>
      <button type="button" disabled={busy} onClick={() => onApplyReference(reference.trim())} className={button}>Cập nhật chứng từ</button>
    </div>
    {reference.trim() !== (preview.header?.supplierDeliveryReference?.trim() ?? '') && <p className="text-xs text-amber-800">Bấm “Cập nhật chứng từ” để kiểm tra lại trước khi tạo phiếu.</p>}
    <p className="text-xs text-on-surface-variant">Có thể dùng chung hóa đơn và số lô cho nhiều đợt. Mỗi đợt có chứng từ riêng; ngày giờ nhận hàng được hệ thống ghi khi tạo phiếu.</p>
    {noDocument && <div className="space-y-3 text-sm">
      {preview.similarContentReceipt && <div role="status" className="space-y-2 rounded-lg bg-amber-50 p-3 text-amber-950">
        <p className="font-semibold">Nội dung hàng trùng phiếu trước</p><PreviousReceipt receipt={preview.similarContentReceipt} />
        <p>Đối chiếu hàng thực giao và ghi lý do xác nhận đợt mới để tránh nhập trùng.</p>
      </div>}
      <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => onConfirm(event.target.checked)} />
        <span>Tôi xác nhận đây là đợt giao hàng mới, không có chứng từ giao hàng.</span>
      </label>
      {preview.similarContentReceipt && <label className="block font-medium">Lý do xác nhận đợt mới
        <textarea aria-label="Lý do xác nhận đợt mới" required maxLength={1000} value={reason} disabled={busy} onChange={event => onReason(event.target.value)}
          className="mt-1 block min-h-20 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2" />
      </label>}
    </div>}
  </section>
}
