import { useRealtimeRefresh } from '@/hooks/useRealtimeRefresh'
import { usePermission } from '@/context/PermissionContext'
import { useDetailBusy } from '@/hooks/useDetailBusy'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import QuantityDisplay from '@/components/ui/QuantityDisplay'
import PackagingDescription from '@/components/ui/PackagingDescription'
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CheckCircle2, PackageMinus, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { usePageHeader } from '@/context/PageHeaderContext';
import { useToast } from '@/context/ToastContext';
import { describeError } from '@/api/client';
import { goodsReceiptsApi, type GoodsReceipt, type GoodsReceiptItem, type PlannedReceiptItem } from '@/api/goodsReceiptsApi';
import ConfirmModal from '@/components/ui/ConfirmModal'
import DetailModal from '@/components/ui/DetailModal'
import EmptyTableRow from '@/components/ui/EmptyTableRow'
import { formatVnd } from '@/utils/money';
import { formatDate, formatDateTime, formatQty } from '@/utils/units';
import ReceiptLineModal from './ReceiptLineModal'
import ReceiptCorrectionModal from './ReceiptCorrectionModal'
import { useAuth } from '@/context/AuthContext'
import SupplierSelect from './SupplierSelect'
import { RECEIPTS_BASE, RECEIPT_SOURCE_LABEL, RECEIPT_STATUS_BADGE_CLASS, RECEIPT_STATUS_LABEL, isoToLocalInput, localInputToIso, nowLocalInput } from './receiptLabels';
import DateInput, { DateTimeInput } from '@/components/ui/DateInput'

import ApprovalHistory from './ApprovalHistory'
import ReceiptQualityView from './ReceiptQualityView'
import RejectedGoodsModal from './RejectedGoodsModal'

type Dialog = null | 'confirm' | 'reject' | 'cancel' | 'delete'

const inputClassName =
  'w-full h-10 px-3 rounded-lg border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors'

export default function GoodsReceiptDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const { currentRole, user } = useAuth()
  const { has } = usePermission()
  const canApproveReceipt = currentRole === 'agent'
  const [correction, setCorrection] = useState<'return' | 'reverse' | null>(null)
  const [handlingItemId, setHandlingItemId] = useState<string | null>(null)

  const [receipt, setReceipt] = useState<GoodsReceipt | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [rejectionReason, setRejectionReason] = useState('')
  const [busy, setBusy] = useState(false)
  useDetailBusy(busy)
  const [lineEditor, setLineEditor] = useState<GoodsReceiptItem | PlannedReceiptItem | 'new' | null>(null)
  const [itemToRemove, setItemToRemove] = useState<GoodsReceiptItem | null>(null)
  const [headerOpen, setHeaderOpen] = useState(false)

  usePageHeader({ title: receipt ? `Phiếu nhập ${receipt.receiptNumber}` : 'Phiếu nhập hàng', subtitle: 'Các dòng hàng, số lô và hạn dùng' })

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setReceipt(await goodsReceiptsApi.get(id))
      setLoadError(null)
    } catch (err) {
      setLoadError(describeError(err, 'Không tải được phiếu nhập'))
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  useRealtimeRefresh(['inventory', 'notifications'], load)

  const run = async (action: () => Promise<GoodsReceipt | void>, onOk: (r: GoodsReceipt | void) => void, failure: string) => {
    setBusy(true)
    try {
      onOk(await action())
      setDialog(null)
    } catch (err) {
      showToast(describeError(err, failure), 'error')
    } finally {
      setBusy(false)
    }
  }

  const removeItem = async () => {
    if (!itemToRemove) return
    setBusy(true)
    try {
      setReceipt(await goodsReceiptsApi.removeItem(id, itemToRemove.id))
      showToast('Đã xóa dòng hàng', 'success')
      setItemToRemove(null)
    } catch (err) {
      showToast(describeError(err, 'Không xóa được dòng hàng'), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (loading && !receipt) return <div className="max-w-[1600px] mx-auto p-space-md text-on-surface-variant animate-pulse">Đang tải phiếu nhập...</div>
  if (!receipt) {
    return (
      <div className="max-w-[1600px] mx-auto p-space-md flex flex-col gap-3">
        <p className="text-rose-700">{loadError ?? 'Không tìm thấy phiếu nhập.'}</p>
        <Link to={RECEIPTS_BASE} className="text-emerald-700 font-medium hover:underline">
          Về danh sách phiếu nhập
        </Link>
      </div>
    )
  }

  const rejected = receipt.status === 'REJECTED'
  const editable = receipt.status === 'DRAFT' || rejected
  const plannedItems = editable ? receipt.plannedItems ?? [] : []
  const hasReceivedItems = receipt.items.length > 0
  const pendingRejectedItems = receipt.items.filter(item => (item.rejectedQuantity ?? 0) > (item.returnedRejectedQuantity ?? 0))
  const pendingApproval = receipt.status === 'PENDING_APPROVAL'
  const mayPostDirectly = has('GOODS_RECEIPTS.CONFIRM') && (receipt.purchasePlanId
    ? currentRole === 'agent' || currentRole === 'sales_staff'
    : currentRole === 'agent' && !!user?.id && receipt.createdBy === user.id)
  const cannotSubmit = receipt.items.length === 0 ? 'Thêm ít nhất một dòng hàng trước khi xác nhận.' : null

  return (
    <div className="max-w-[1600px] mx-auto flex flex-col gap-space-lg p-space-md">
      {!!receipt.corrections?.length && <ul className="flex flex-wrap gap-3 text-sm">
        {receipt.corrections.map(move => <li key={move.id}>
          <Link className="text-emerald-700 underline" to={`/agent/inventory/history?movementId=${move.id}`}>
            {move.reasonCode === 'RECEIPT_REVERSAL' ? 'Đảo phiếu' : move.reasonCode === 'SUPPLIER_RETURN_REFUND' ? 'Trả để hoàn tiền' :
              move.reasonCode === 'SUPPLIER_RETURN_REPLACEMENT' ? 'Trả để giao bù' : 'Trả nhà cung cấp (chưa xác định phương án)'} · {move.movementNumber}
          </Link>
        </li>)}
      </ul>}
      {correction && <ReceiptCorrectionModal receipt={receipt} reverse={correction === 'reverse'} onClose={() => setCorrection(null)}
        onSaved={number => { setCorrection(null); showToast(`Đã ghi biến động ${number}`, 'success'); void load() }} />}
      {handlingItemId && <RejectedGoodsModal receipt={receipt} onClose={() => setHandlingItemId(null)}
        onSaved={updated => {setReceipt(updated);setHandlingItemId(null);showToast('Đã ghi nhận xử lý hàng lỗi.', 'success')}} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-mono font-bold text-slate-900">{receipt.receiptNumber}</span>
          <span className={`text-[11px] font-bold px-2 py-0.5 rounded uppercase tracking-wide ${RECEIPT_STATUS_BADGE_CLASS[receipt.status]}`}>{RECEIPT_STATUS_LABEL[receipt.status]}</span>
          <span className="text-xs text-slate-500">{RECEIPT_SOURCE_LABEL[receipt.sourceType] ?? receipt.sourceType}</span>
        </div>
        {receipt.status === 'CONFIRMED' && pendingRejectedItems.length > 0 && <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}>
          <button type="button" disabled={busy} onClick={() => setHandlingItemId('all')}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 text-sm font-semibold text-amber-800"><PackageMinus size={16} /> Xử lý hàng lỗi</button>
        </PermissionAction>}
        {receipt.status === 'CONFIRMED' && (currentRole === 'agent' || currentRole === 'admin') &&
          <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              {receipt.items.some(item => item.baseQuantity > 0) && <button type="button" disabled={busy} onClick={() => setCorrection('return')}
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-emerald-200 bg-emerald-50 px-4 text-sm font-semibold text-emerald-700 shadow-sm transition-colors hover:border-emerald-300 hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
                <PackageMinus size={16} aria-hidden="true" /> Trả hàng đã nhập kho
              </button>}
              {!receipt.corrections?.length && !receipt.items.some(item => (item.returnedRejectedQuantity ?? 0) > 0) && <button type="button" disabled={busy} onClick={() => setCorrection('reverse')}
                className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-rose-200 bg-white px-4 text-sm font-semibold text-rose-700 shadow-sm transition-colors hover:border-rose-300 hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50">
                <RotateCcw size={16} aria-hidden="true" /> Đảo phiếu nhập
              </button>}
            </div>
          </PermissionAction>}
        {editable && (
          <div className="flex flex-wrap items-center gap-2">
            <PermissionAction codes={["GOODS_RECEIPTS.DELETE"]}><button type="button" onClick={() => setDialog('delete')} className="h-10 px-3 rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 text-sm font-medium shadow-sm">
              Xóa phiếu
            </button></PermissionAction>
            <PermissionAction codes={["GOODS_RECEIPTS.CANCEL"]}><button type="button" onClick={() => setDialog('cancel')} className="h-10 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium shadow-sm">
              Hủy phiếu
            </button></PermissionAction>
            <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}><button
              type="button"
              onClick={() => run(() => goodsReceiptsApi.submit(id), (r) => {
                if (!r) return
                setReceipt(r)
                showToast(r.status === 'CONFIRMED' ? 'Đã xác nhận và ghi kho' : 'Đã gửi phiếu cho chủ cửa hàng duyệt', 'success')
              }, 'Không xử lý được phiếu nhập')}
              disabled={busy || cannotSubmit !== null}
              title={cannotSubmit ?? undefined}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm disabled:opacity-50"
            >
              {mayPostDirectly ? 'Xác nhận nhập hàng' : (rejected ? 'Gửi duyệt lại' : 'Gửi duyệt')}
            </button></PermissionAction>
          </div>
        )}
        {pendingApproval && canApproveReceipt && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => { setRejectionReason(''); setDialog('reject') }} disabled={busy}
              className="h-10 px-3 rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 text-sm font-medium shadow-sm">
              Từ chối
            </button>
            <button type="button" onClick={() => setDialog('confirm')} disabled={busy}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm">
              <CheckCircle2 size={16} /> Phê duyệt
            </button>
          </div>
        </PermissionAction>}
      </div>

      {editable && mayPostDirectly && (
        <p className="text-sm text-on-surface-variant">Phiếu đủ điều kiện được ghi kho ngay. Phiếu có ngoại lệ sẽ chuyển sang chờ duyệt.</p>
      )}
      {pendingApproval && (
        <p className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Phiếu đang chờ chủ cửa hàng duyệt. Tồn kho sẽ tăng khi phiếu được phê duyệt.
        </p>
      )}
      <ApprovalHistory events={receipt.approvalHistory} />
      {rejected && (
        <div className="rounded-lg bg-rose-50 px-4 py-3 text-sm text-rose-900">
          <p className="font-semibold">Lý do từ chối</p>
          <p className="whitespace-pre-wrap break-words">{receipt.rejectionReason}</p>
          <p className="mt-2">Kiểm tra, chỉnh sửa phiếu và gửi duyệt lại.</p>
        </div>
      )}

      <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm p-4">
        <div className="flex items-start justify-between gap-3">
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-8 gap-y-3 text-sm flex-1">
            <div>
              <dt className="text-slate-500">Nhà cung cấp</dt>
              <dd className="font-medium">{receipt.supplierName}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Số hóa đơn</dt>
              <dd className="font-medium font-mono">{receipt.supplierInvoiceNumber ?? '-'}</dd>
            </div>
            {receipt.supplierDeliveryReference && <div>
              <dt className="text-slate-500">Mã chứng từ giao hàng</dt>
              <dd className="font-mono">{receipt.supplierDeliveryReference}</dd>
            </div>}
            {receipt.purchasePlanId && <PermissionAction codes={['REPLENISHMENT.READ']}><div>
              <dt className="text-slate-500">Kế hoạch nhập</dt>
              <dd><Link className="text-emerald-700 underline" to={`/agent/inventory/planning?section=purchase-plans&plan=${receipt.purchasePlanId}`}>Theo dõi các đợt nhận</Link></dd>
            </div></PermissionAction>}
            <div>
              <dt className="text-slate-500">Ngày hóa đơn</dt>
              <dd className="font-medium">{formatDate(receipt.supplierInvoiceDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Nhận hàng lúc</dt>
              <dd className="font-medium">{formatDateTime(receipt.receivedAt)}</dd>
            </div>
            {receipt.confirmedAt ? (
              <div>
                <dt className="text-slate-500">Xác nhận lúc</dt>
                <dd className="font-medium">{formatDateTime(receipt.confirmedAt)}</dd>
              </div>
            ) : null}
            {receipt.cancelledAt ? (
              <div className="col-span-2">
                <dt className="text-slate-500">Đã hủy lúc {formatDateTime(receipt.cancelledAt)}</dt>
                <dd className="font-medium">{receipt.cancelReason ?? 'Không ghi lý do'}</dd>
              </div>
            ) : null}
            {receipt.note ? (
              <div className="col-span-2 lg:col-span-4">
                <dt className="text-slate-500">Ghi chú</dt>
                <dd className="font-medium whitespace-pre-line">{receipt.note}</dd>
              </div>
            ) : null}
          </dl>
          {editable ? (
            <PermissionAction codes={["GOODS_RECEIPTS.UPDATE"]}><button type="button" onClick={() => setHeaderOpen(true)} className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:text-emerald-800 shrink-0">
              <Pencil size={14} /> Sửa thông tin
            </button></PermissionAction>
          ) : null}
        </div>
      </div>

      {receipt.originalReceiptId && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        Phiếu nhập giao bù · Phiếu nhập gốc: <Link className="font-mono underline" to={`${RECEIPTS_BASE}/${receipt.originalReceiptId}`}>{receipt.originalReceiptNumber}</Link>.
        {' '}Hàng đạt sẽ tự cập nhật vào yêu cầu giao bù khi xác nhận.
      </div>}
      {receipt.status === 'CONFIRMED' ? (
        <div className="text-sm text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
          Phiếu đã nhập kho: các lô được tạo hoặc cộng thêm và một phiếu kho nhập đã ghi sổ. Phiếu đã xác nhận không sửa hay hủy được; nếu nhập sai, dùng{' '}
          <Link to="/agent/inventory" className="font-medium underline">
            điều chỉnh kho
          </Link>{' '}
          ở màn Tồn kho, xem lại ở{' '}
          <Link to={`/agent/inventory/history?goodsReceiptId=${receipt.id}`} className="font-medium underline">
            Biến động kho
          </Link>
          .
        </div>
      ) : null}

      {hasReceivedItems && <ReceiptQualityView posted={receipt.status === 'CONFIRMED'} lines={receipt.items.map(item => ({
        id: item.id, productId: item.storeProductId, productName: item.productName, sku: item.sku,
        packaging: item.packagingName || item.unitName, received: item.receivedQuantity, rejected: item.rejectedQuantity ?? 0,
        returnedRejected: item.returnedRejectedQuantity ?? 0, replacementRequested: item.replacementRequestedQuantity ?? 0,
        lot: item.supplierLotNumber, expiry: item.expiryDate, manufacture: item.manufacturingDate,
        qualityNote: item.qualityNote, amount: item.lineTotalAmount,
      }))} headerAction={editable && <PermissionAction codes={['GOODS_RECEIPTS.ADD_ITEM']}><button type="button" onClick={() => setLineEditor('new')} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-sm font-medium text-white"><Plus size={16} /> Thêm lô / dòng hàng</button></PermissionAction>}
        actions={editable ? line => {
          const item = receipt.items.find(entry => entry.id === line.id)!
          return <>
            <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}><button type="button" aria-label={`Sửa lô ${line.lot || line.productName}`} className="rounded-lg border border-outline-variant px-3 py-2 text-sm" onClick={() => setLineEditor(item)}>Sửa lô</button></PermissionAction>
            <PermissionAction codes={['GOODS_RECEIPTS.DELETE']}><button type="button" aria-label={`Xóa lô ${line.lot || line.productName}`} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700" onClick={() => setItemToRemove(item)}>Xóa lô</button></PermissionAction>
          </>
        } : receipt.status === 'CONFIRMED' ? line => (line.rejected - (line.returnedRejected ?? 0) > 0 &&
          <PermissionAction codes={['GOODS_RECEIPTS.UPDATE']}><button type="button" onClick={() => setHandlingItemId('all')}
            className="rounded-lg border border-amber-200 px-3 py-2 text-sm font-medium text-amber-800">Xử lý hàng lỗi lô {line.lot || 'không có số lô'}</button></PermissionAction>) : undefined} />}
      {(!hasReceivedItems || plannedItems.length > 0) && <div className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-outline-variant">
          <h3 className="font-semibold text-on-surface">Các dòng hàng ({receipt.items.length + plannedItems.length})</h3>
          {editable ? (
            <PermissionAction codes={["GOODS_RECEIPTS.ADD_ITEM"]}><button type="button" onClick={() => setLineEditor('new')} className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-medium shadow-sm">
              <Plus size={16} /> Thêm dòng hàng
            </button></PermissionAction>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container-low text-xs text-on-surface-variant uppercase tracking-wider border-b border-outline-variant">
              <tr>
                <th className="py-3 px-4 font-medium">Sản phẩm</th>
                <th className="py-3 px-3 font-medium">Lô / Hạn dùng</th>
                <th className="py-3 px-3 font-medium text-right">Số lượng nhập</th>
                <th className="py-3 px-3 font-medium text-right">Quy ra kho</th>
                <th className="py-3 px-3 font-medium text-right">Đơn giá nhập</th>
                <th className="py-3 px-3 font-medium text-right">Thành tiền</th>
                {editable ? <th className="py-3 px-4 font-medium text-right">Thao tác</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/50 text-sm">
              {receipt.items.length === 0 && plannedItems.length === 0 ? (
                <EmptyTableRow colSpan={editable ? 7 : 6} message={editable ? 'Chưa có dòng hàng. Bấm "Thêm dòng hàng" để nhập sản phẩm.' : 'Phiếu không có dòng hàng.'} />
              ) : (
                <>
                  {(hasReceivedItems ? [] : receipt.items).map((it) => (
                    <tr key={it.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{it.productName}</div>
                        <div className="font-mono text-xs text-slate-500">{it.sku}</div>
                        <PackagingDescription packaging={it.displayPackaging} baseUnit={it.baseUnit ?? ''} />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-mono text-xs">{it.supplierLotNumber ?? 'Không có số lô'}</div>
                        <div className="text-xs text-slate-500">{it.expiryDate ? `HSD ${formatDate(it.expiryDate)}` : 'Không có hạn'}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">
                        <QuantityDisplay value={it.baseQuantity} baseUnit={it.baseUnit ?? ''}
                          packaging={{ ...it.displayPackaging, unitCode: it.unitCode || it.unitName, conversionToBase: it.conversionToBaseSnapshot }} intent="purchase" />
                      </td>
                      <td className="py-2.5 px-3 text-right text-slate-600"><QuantityDisplay value={it.baseQuantity} baseUnit={it.baseUnit ?? ''} packaging={it.displayPackaging} intent="equivalent" /></td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(it.purchaseUnitCost)}</td>
                      <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap font-semibold">{formatVnd(it.lineTotalAmount)}</td>
                      {editable ? (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <PermissionAction codes={["GOODS_RECEIPTS.UPDATE"]}><button type="button" aria-label={`Sửa dòng ${it.productName}`} className="p-1.5 rounded text-slate-500 hover:text-emerald-700 hover:bg-slate-100" onClick={() => setLineEditor(it)}>
                            <Pencil size={16} />
                          </button></PermissionAction>
                          <PermissionAction codes={["GOODS_RECEIPTS.DELETE"]}><button type="button" aria-label={`Xóa dòng ${it.productName}`} className="p-1.5 rounded text-slate-500 hover:text-rose-700 hover:bg-slate-100" onClick={() => setItemToRemove(it)}>
                            <Trash2 size={16} />
                          </button></PermissionAction>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                  {plannedItems.map(line => (
                    <tr key={line.storeProductId} className="bg-surface-container-low/50">
                      <td className="px-4 py-2.5">
                        <div className="font-medium">{line.productName}</div>
                        <div className="font-mono text-xs text-on-surface-variant">{line.sku}</div>
                      </td>
                      <td className="px-3 py-2.5 text-on-surface-variant">Chưa nhập thực nhận</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {line.suggestedPurchaseQuantity > 0 ? `Gợi ý ${formatQty(line.suggestedPurchaseQuantity)} ${line.purchaseUnit}` : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatQty(line.remainingBaseQuantity)} {line.baseUnit} còn lại</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{line.estimatedUnitCost == null ? '—' : formatVnd(line.estimatedUnitCost)}</td>
                      <td className="px-3 py-2.5 text-right">—</td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <PermissionAction codes={['GOODS_RECEIPTS.ADD_ITEM']}>
                          <button type="button" className="font-medium text-primary underline" onClick={() => setLineEditor(line)}
                            aria-label={`Nhập thực nhận ${line.productName}`}>Nhập thực nhận</button>
                        </PermissionAction>
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50 font-semibold">
                    <td className="py-2.5 px-4" colSpan={5}>
                      Tổng cộng
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums whitespace-nowrap">{formatVnd(receipt.totalAmount)}</td>
                    {editable ? <td /> : null}
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>}

      {lineEditor !== null ? (
        <ReceiptLineModal
          receiptId={id}
          purchasePlanId={receipt.purchasePlanId}
          item={lineEditor !== 'new' && 'id' in lineEditor ? lineEditor : null}
          plannedItem={lineEditor !== 'new' && 'suggestedPurchaseQuantity' in lineEditor ? lineEditor : undefined}
          onClose={() => setLineEditor(null)}
          onSaved={(r) => {
            setReceipt(r)
            setLineEditor(null)
          }}
        />
      ) : null}

      {headerOpen ? (
        <ReceiptHeaderModal
          receipt={receipt}
          onClose={() => setHeaderOpen(false)}
          onSaved={(r) => {
            setReceipt(r)
            setHeaderOpen(false)
          }}
        />
      ) : null}

      <PermissionAction codes={["GOODS_RECEIPTS.DELETE"]}><ConfirmModal
        open={itemToRemove !== null}
        title="Xóa dòng hàng"
        message={`Xóa dòng "${itemToRemove?.productName ?? ''}" khỏi phiếu nhập?`}
        confirmLabel="Xóa dòng"
        tone="danger"
        busy={busy}
        onConfirm={removeItem}
        onClose={() => setItemToRemove(null)}
      /></PermissionAction>

      {pendingApproval && canApproveReceipt && <PermissionAction codes={["GOODS_RECEIPTS.CONFIRM"]}><ConfirmModal
        open={dialog === 'confirm'}
        title="Phê duyệt phiếu nhập"
        message={
          <>
            <p>
              Phiếu có <strong>{receipt.items.length} dòng</strong>, tổng <strong>{formatVnd(receipt.totalAmount)}</strong>. Phê duyệt sẽ tăng tồn kho, ghi nhận lô hàng và tạo biến động nhập kho.
            </p>
            <p className="mt-2 text-slate-500">Sau khi xác nhận, phiếu không sửa hay hủy được; nhập sai thì sửa bằng điều chỉnh kho.</p>
          </>
        }
        confirmLabel="Phê duyệt"
        busy={busy}
        onConfirm={() =>
          run(
            () => goodsReceiptsApi.confirm(id),
            (r) => {
              if (!r) return
              setReceipt(r)
              showToast('Đã nhập kho thành công', 'success')
            },
            'Không xác nhận được phiếu nhập',
          )
        }
        onClose={() => setDialog(null)}
      /></PermissionAction>}

      {pendingApproval && canApproveReceipt && <PermissionAction codes={['GOODS_RECEIPTS.CONFIRM']}><ConfirmModal
        open={dialog === 'reject'}
        title="Từ chối phiếu nhập"
        message="Tồn kho giữ nguyên. Nhân viên có thể chỉnh sửa phiếu và gửi duyệt lại."
        confirmLabel="Từ chối"
        cancelLabel="Quay lại"
        tone="danger"
        busy={busy}
        confirmDisabled={!rejectionReason.trim()}
        onConfirm={() => run(() => goodsReceiptsApi.reject(id, rejectionReason.trim()), (r) => {
          if (!r) return
          setReceipt(r)
          showToast('Đã từ chối phiếu nhập', 'success')
        }, 'Không từ chối được phiếu nhập')}
        onClose={() => setDialog(null)}
      >
        <label htmlFor="gr-rejection" className="text-sm font-medium text-slate-700">Lý do từ chối</label>
        <textarea id="gr-rejection" className="w-full min-h-[64px] px-3 py-2 rounded-lg border border-slate-200 text-sm" required
          maxLength={1000} value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} />
      </ConfirmModal></PermissionAction>}

      <ConfirmModal
        open={dialog === 'cancel'}
        title="Hủy phiếu nhập"
        message="Phiếu bị hủy và tồn kho giữ nguyên."
        confirmLabel="Hủy phiếu"
        tone="danger"
        busy={busy}
        onConfirm={() =>
          run(
            () => goodsReceiptsApi.cancel(id, cancelReason.trim()),
            (r) => r && setReceipt(r),
            'Không hủy được phiếu',
          )
        }
        onClose={() => setDialog(null)}
      >
        <div className="space-y-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="gr-cancel">
            Lý do (không bắt buộc)
          </label>
          <textarea id="gr-cancel" className="w-full min-h-[64px] px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500" maxLength={1000} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
        </div>
      </ConfirmModal>

      <PermissionAction codes={["GOODS_RECEIPTS.DELETE"]}><ConfirmModal
        open={dialog === 'delete'}
        title="Xóa phiếu nhập"
        message="Phiếu sẽ bị xóa khỏi danh sách."
        confirmLabel="Xóa phiếu"
        tone="danger"
        busy={busy}
        onConfirm={() =>
          run(
            () => goodsReceiptsApi.remove(id),
            () => {
              showToast('Đã xóa phiếu nhập', 'success')
              navigate(RECEIPTS_BASE)
            },
            'Không xóa được phiếu',
          )
        }
        onClose={() => setDialog(null)}
      /></PermissionAction>
    </div>
  )
}

function ReceiptHeaderModal({ receipt, onClose, onSaved }: { receipt: GoodsReceipt; onClose: () => void; onSaved: (r: GoodsReceipt) => void }) {
  const { showToast } = useToast()
  const [supplierId, setSupplierId] = useState(receipt.supplierId)
  const [receivedAt, setReceivedAt] = useState(isoToLocalInput(receipt.receivedAt))
  const [invoiceNumber, setInvoiceNumber] = useState(receipt.supplierInvoiceNumber ?? '')
  const [deliveryReference, setDeliveryReference] = useState(receipt.supplierDeliveryReference ?? '')
  const [invoiceDate, setInvoiceDate] = useState(receipt.supplierInvoiceDate ?? '')
  const [note, setNote] = useState(receipt.note ?? '')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const at = localInputToIso(receivedAt)
    if (!supplierId || !at) return
    setBusy(true)
    try {
      onSaved(
        await goodsReceiptsApi.updateHeader(receipt.id, {
          supplierId,
          receivedAt: at,
          supplierInvoiceNumber: invoiceNumber.trim() || null,
          supplierDeliveryReference: deliveryReference.trim() || null,
          supplierInvoiceDate: invoiceDate || null,
          note: note.trim() || null,
        }),
      )
      showToast('Đã cập nhật thông tin phiếu', 'success')
    } catch (err) {
      showToast(describeError(err, 'Không cập nhật được phiếu'), 'error')
      setBusy(false)
    }
  }

  return (
    <DetailModal open onClose={busy ? () => undefined : onClose} widthClassName="max-w-xl">
      <ModalLayout header={<h3 className="text-lg text-slate-900 font-bold">Sửa thông tin phiếu nhập</h3>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
        <button type="button" className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium text-sm shadow-sm disabled:opacity-50" onClick={onClose} disabled={busy}>
          Hủy
        </button>
        <PermissionAction codes={["GOODS_RECEIPTS.UPDATE"]}><button type="button" className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-sm shadow-sm disabled:opacity-50" onClick={submit} disabled={busy || !supplierId}>
          {busy ? 'Đang lưu...' : 'Lưu'}
        </button></PermissionAction>
      </div>} bodyClassName="space-y-4"><div className="space-y-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="rh-supplier">
            Nhà cung cấp *
          </label>
          <SupplierSelect id="rh-supplier" value={supplierId} onChange={setSupplierId} />
        </div><div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rh-at">
              Thời điểm nhận hàng
            </label>
            <DateTimeInput id="rh-at" className={inputClassName} value={receivedAt} max={nowLocalInput()} onChange={(e) => setReceivedAt(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rh-inv">
              Số hóa đơn
            </label>
            <input id="rh-inv" className={inputClassName} maxLength={100} value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label htmlFor="rh-delivery" className="text-sm font-medium">Mã chứng từ giao hàng</label>
            <input id="rh-delivery" className={inputClassName} maxLength={100} value={deliveryReference} onChange={(e) => setDeliveryReference(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-sm font-medium text-slate-700" htmlFor="rh-invdate">
              Ngày hóa đơn
            </label>
            <DateInput id="rh-invdate" className={inputClassName} value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
          </div>
        </div><div className="space-y-1">
          <label className="text-sm font-medium text-slate-700" htmlFor="rh-note">
            Ghi chú
          </label>
          <textarea id="rh-note" className="w-full min-h-[64px] px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </ModalLayout>
    </DetailModal>
  )
}
