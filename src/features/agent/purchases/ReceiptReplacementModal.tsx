import {useState} from 'react'
import {Link, useNavigate} from 'react-router-dom'
import {goodsReceiptsApi, type ReceiptReturn} from '@/api/goodsReceiptsApi'
import {describeError, saveBlob} from '@/api/client'
import {useWriteOperation} from '@/api/useWriteOperation'
import {usePermission} from '@/context/PermissionContext'
import DetailModal from '@/components/ui/DetailModal'
import ModalLayout from '@/components/ui/ModalLayout'
import Button from '@/components/ui/Button'
import StatusBadge from '@/components/ui/StatusBadge'
import {formatDateTime, formatQtyUnit} from '@/utils/units'
import {RECEIPTS_BASE, RETURN_PROGRESS_LABEL} from './receiptLabels'

export default function ReceiptReplacementModal({item, onClose}: {
  item: ReceiptReturn; onClose: () => void
}) {
  const {has} = usePermission()
  const canLink = has('GOODS_RECEIPTS.CREATE') && ['WAITING', 'PARTIAL'].includes(item.status)
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState('')
  const operation = useWriteOperation()
  async function downloadExcel() {
    setDownloading(true); setError('')
    try {const file = await goodsReceiptsApi.downloadReplacementExcel(item.id); saveBlob(file.blob, file.fileName ?? `Giao-bu-${item.returnNumber}.xlsx`)}
    catch (problem) {setError(describeError(problem, 'Không tải được Excel giao bù'))}
    finally {setDownloading(false)}
  }
  async function createReceipt() {
    if (!canLink || busy) return
    setBusy(true); setError('')
    try {
      const receipt = await goodsReceiptsApi.createReplacement(item.id, operation.keyed({}))
      onClose()
      navigate(`${RECEIPTS_BASE}/${receipt.id}`)
    } catch (problem) {setError(describeError(problem, 'Không tạo được phiếu nhập giao bù'))}
    finally {setBusy(false)}
  }
  return <DetailModal open title="Trả hàng & Giao bù" onClose={onClose} busy={busy} panelClassName="max-w-4xl font-sans text-sm">
    <ModalLayout header={<div><h2 className="text-lg font-semibold">Trả hàng & Giao bù</h2><p className="mt-1 text-sm text-on-surface-variant">{item.returnNumber} · {item.supplierName}</p></div>}
      footer={<div className="flex justify-end gap-2"><Button variant="outlined" disabled={busy} onClick={onClose}>Đóng</Button>
        {item.status !== 'COMPLETED' && item.resolution === 'REPLACEMENT' && has('GOODS_RECEIPTS.READ') && <Button variant="outlined" disabled={busy || downloading} onClick={() => void downloadExcel()}>{downloading ? 'Đang tải...' : 'Tải Excel gửi nhà cung cấp'}</Button>}
        {item.status !== 'COMPLETED' && item.resolution === 'REPLACEMENT' && has('GOODS_RECEIPTS.IMPORT') && <Button variant="outlined" disabled={busy} onClick={() => {onClose(); navigate(`${RECEIPTS_BASE}/import?replacement=${item.id}`)}}>Nhập Excel giao bù</Button>}
        {canLink && <Button onClick={() => void createReceipt()} disabled={busy}>{busy ? 'Đang tạo phiếu...' : 'Tạo phiếu nhập giao bù'}</Button>}</div>}>
      <div className="flex flex-wrap items-center justify-between gap-2"><Link className="font-mono underline" to={`${RECEIPTS_BASE}/${item.receiptId}`}>{item.receiptNumber}</Link><StatusBadge size="xs" label={RETURN_PROGRESS_LABEL[item.status]} /></div>
      <p className="text-on-surface-variant">{item.source === 'REJECTED_GOODS' ? 'Hàng lỗi khi nhập' : 'Hàng đã nhập kho'} · {formatDateTime(item.returnedAt)}</p>
      {item.reason && <p className="whitespace-pre-wrap break-words">{item.reason}</p>}
      <div className="overflow-x-auto rounded-lg border border-outline-variant"><table className="w-full min-w-[600px] text-left text-sm"><thead className="bg-surface-container-low text-xs"><tr>
        {['Sản phẩm / Lô trả', 'Đã trả', 'Yêu cầu bù', 'Đã giao', 'Còn thiếu'].map(label => <th className="px-3 py-2 font-medium" key={label}>{label}</th>)}
      </tr></thead><tbody className="divide-y divide-outline-variant">{item.lines.map(line => <tr key={line.receiptItemId}>
        <td className="px-3 py-2"><p className="font-medium">{line.productName}</p><p className="text-xs text-on-surface-variant">{line.lotNumber || 'Không có số lô'}</p></td>
        {[line.returnedBaseQuantity, line.requestedBaseQuantity, line.deliveredBaseQuantity, line.remainingBaseQuantity].map((quantity, index) => <td key={index} className="whitespace-nowrap px-3 py-2 tabular-nums">{formatQtyUnit(quantity / line.conversionToBase, line.unitCode)}</td>)}
      </tr>)}</tbody></table></div>
      {item.deliveries.length > 0 && <div><p className="mb-2 font-semibold">Phiếu nhập đã giao bù</p><div className="flex flex-wrap gap-3">{item.deliveries.map(delivery => <Link key={delivery.receiptId} className="font-mono text-emerald-700 underline" to={`${RECEIPTS_BASE}/${delivery.receiptId}`}>{delivery.receiptNumber}</Link>)}</div></div>}
      {canLink && <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">Khi nhà cung cấp giao hàng, tạo phiếu nhập giao bù mới và nhập các lô thực nhận. Hệ thống tự liên kết với yêu cầu này và phiếu nhập gốc; chỉ hàng đạt được tính vào tiến độ khi xác nhận nhập kho.</p>}
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
    </ModalLayout>
  </DetailModal>
}
