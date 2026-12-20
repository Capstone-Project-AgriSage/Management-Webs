import RefundTransferForm from './RefundTransferForm'
import CounterReplacementPicker from './CounterReplacementPicker'
import OrderInvoiceModal from '@/features/orders/OrderInvoiceModal'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Copy, RefreshCw } from 'lucide-react'
import Select from '@/components/ui/Select'
import ExchangeDialog from './ExchangeDialog'
import { useExchangeBase } from './exchangePaths'
import { exchangeField as input, exchangePrimary, exchangeSecondary, exchangeDanger, exchangeSection } from './exchangeStyles'
import { vnDateTime } from '@/utils/date'
import { exchangesApi, exchangeMethod, exchangeOriginal, exchangeProgress, exchangeRefundMethod, isCreditOriginal, isOneTrip, payOsDue, type Exchange, type ExchangeRefundMethod, type RefundBank } from '@/api/exchangesApi'
import type { SalesReturn } from '@/api/returnsApi'
import { refundsApi } from '@/api/refundsApi'
import { stockApi, type StockLot } from '@/api/stockApi'
import { usePermission } from '@/context/PermissionContext'
import StatusBadge from '@/components/ui/StatusBadge'
import ConfirmModal from '@/components/ui/ConfirmModal'
import ReturnCollectionPanel from '@/features/agent/returns/ReturnCollectionPanel'
import type { CollectionActions } from '@/features/agent/returns/collectionActions'
import { formatVnd } from '@/utils/money'
import { requiresCompensationReview } from '@/features/agent/returns/returnLabels'
const conditions: Record<string, string> = { RESELLABLE: 'Còn bán được — nhập kho', STORE_FAULT: 'Không bán được — lỗi cửa hàng, được bù trừ', DAMAGED: 'Hư hỏng — không nhận đổi nếu không do cửa hàng', EXPIRED: 'Hết hạn — không nhận đổi nếu không do cửa hàng', UNUSABLE: 'Không dùng được — không nhận đổi nếu không do cửa hàng' }
const actions: Record<string, string> = { approve: 'Duyệt yêu cầu', reject: 'Từ chối', cancel: 'Hủy yêu cầu', receive: 'Xác nhận đã thu hồi', 'complete-inspection': 'Chốt kiểm tra và nhập kho', complete: 'Quyết toán và giao hàng mới', refund: 'Đổi cách hoàn tiền', 'complete-refund': 'Ghi nhận chuyển khoản hoàn' }
const historyLabels: Record<string, string> = { EXCHANGE_CHOOSE_REPLACEMENTS: 'Chọn hàng mới', EXCHANGE_REQUESTED: 'Tạo yêu cầu', EXCHANGE_APPROVE: 'Duyệt yêu cầu', EXCHANGE_REJECT: 'Từ chối', EXCHANGE_CANCEL: 'Hủy yêu cầu', EXCHANGE_RECEIVE: 'Nhận hàng thu hồi', EXCHANGE_INSPECT: 'Ghi nhận kiểm tra', EXCHANGE_COMPLETE_INSPECTION: 'Chốt kiểm tra', EXCHANGE_COMPLETE: 'Hoàn tất đổi hàng', EXCHANGE_ASSIGN_PICKUP: 'Phân công lấy hàng', EXCHANGE_CANCEL_PICKUP: 'Hủy lượt lấy hàng', EXCHANGE_CHANGE_METHOD: 'Đổi cách đổi hàng', EXCHANGE_COMPLETE_AT_DOOR: 'Đổi xong tại nhà', EXCHANGE_REFUSED_AT_DOOR: 'Không đổi được tại nhà', EXCHANGE_EXPIRED: 'Tự hủy: quá 3 ngày chưa thanh toán', EXCHANGE_COMPLETE_REFUND: 'Ghi nhận chuyển khoản hoàn' }
const refundLabel = (method: string, status: string) => method === 'EXCHANGE_CREDIT' ? 'Bù trừ đổi hàng' : method === 'BANK_TRANSFER' ? 'Hoàn chuyển khoản' : status === 'PENDING' ? 'Tiền mặt qua tài xế — chờ giao khách' : 'Hoàn tiền mặt'
const emptyBank: RefundBank = { bankName: '', accountNumber: '', accountHolder: '' }
function CopyValue({ label, value }: { label: string; value: string }) {
 return <div><dt className="text-on-surface-variant">{label}</dt><dd className="mt-1 flex items-center gap-2 font-semibold"><span className="break-all">{value}</span><button type="button" aria-label={`Chép ${label.toLowerCase()}`} className="rounded p-1 text-on-surface-variant hover:bg-surface-container" onClick={() => void navigator.clipboard?.writeText(value)}><Copy size={14} aria-hidden="true" /></button></dd></div>
}
export default function ExchangeDetailPage() {
 const { id = '' } = useParams()
 const { has } = usePermission()
 const navigate = useNavigate()
 const base = useExchangeBase()
 const close = () => navigate(base, { replace: true })
 const [showInvoice, setShowInvoice] = useState(false)
 const [data, setData] = useState<Exchange | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
 const [dialog, setDialog] = useState<string | null>(null); const [reason, setReason] = useState(''); const [reference, setReference] = useState('')
 const [inspections, setInspections] = useState<Record<string, { condition: string; note: string }>>({})
 const [lots, setLots] = useState<Record<string, StockLot[]>>({}); const [picks, setPicks] = useState<Record<string, number>>({})
 const [proofError, setProofError] = useState('')
 const [proof, setProof] = useState<{ url: string; name: string } | null>(null); const [uploading, setUploading] = useState(false)
 const [refundChoice, setRefundChoice] = useState<ExchangeRefundMethod>('CASH_ON_DELIVERY'); const [bank, setBank] = useState<RefundBank>(emptyBank)
 const load = useCallback(async () => { try { setData(await exchangesApi.get(id)); setError('') } catch(e) { setError(e instanceof Error ? e.message : 'Không tải được yêu cầu') } }, [id])
 useEffect(() => {
  let active = true
  exchangesApi.get(id).then(value => { if (active) { setData(value); setError('') } }).catch(error => { if (active) setError(error instanceof Error ? error.message : 'Không tải được yêu cầu') })
  return () => { active = false }
 }, [id])
 // Lots are picked at the counter only: an exchange at home reserves FEFO lots and its delivery note may change them.
 useEffect(() => {
  if (!data || data.status !== 'READY_TO_COMPLETE' || data.method === 'AT_HOME' || !has('EXCHANGES.COMPLETE')) return
  let active = true
  const products = [...new Set(data.replacements.map(i => i.storeProductId))]
  Promise.all(products.map(async productId => {
   const result: StockLot[] = []; let page = 1
   while (true) { const r = await stockApi.getLots({ storeProductId: productId, status: 'ACTIVE', hasStock: true, page, pageSize: 100 }); result.push(...r.items.filter(l => !l.isExpired && l.quantityAvailable > 0)); if (page >= r.totalPages) break; page++ }
   return [productId, result] as const
  })).then(rows => { if (active) setLots(Object.fromEntries(rows)) }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'Không tải được lô thay thế') })
  return () => { active = false }
 }, [data, has])
 const run = async (call: () => Promise<Exchange>) => {
  setBusy(true); setError('')
  try { setData(await call()); setDialog(null); setReason(''); setProof(null); setProofError(''); return true } catch(e) { setError(e instanceof Error ? e.message : 'Không xử lý được đổi hàng'); return false } finally { setBusy(false) }
 }
 if (!data) return <ExchangeDialog title="Chi tiết đổi hàng" subtitle="Thông tin yêu cầu và tiến trình xử lý" footer={<div className="flex justify-end gap-3"><button type="button" className={exchangeSecondary} onClick={close}>Đóng</button>{error && <button type="button" className={exchangePrimary} onClick={load}>Tải lại</button>}</div>}><p role={error ? 'alert' : 'status'} className={error ? 'text-sm text-rose-700' : 'py-8 text-center text-sm text-on-surface-variant'}>{error || 'Đang tải yêu cầu đổi hàng...'}</p></ExchangeDialog>
 const atHome = data.method === 'AT_HOME'
 // One trip (2026-12-07): approval creates the replacement; the driver settles the exchange at the door.
 const oneTrip = isOneTrip(data)
 const settlement = data.settlement ?? null
 const credit = settlement?.originalSettlement === 'CREDIT' && !data.deferredCounterSettlement
 const transferDue = settlement?.transferDue ?? 0
 const can = (action: string) => action === 'complete-refund' ? has('EXCHANGES.COMPLETE') : has(`EXCHANGES.${action.toUpperCase().replaceAll('-', '_')}`)
 const available = oneTrip
  ? data.status === 'REQUESTED' ? ['approve', 'reject', 'cancel'] : data.status === 'APPROVED' ? ['cancel'] : data.status === 'COMPLETED' && transferDue > 0 ? ['complete-refund'] : []
  : data.status === 'REQUESTED' ? ['approve', 'reject', 'cancel'] : data.status === 'APPROVED' ? ['receive', 'cancel'] : data.status === 'RECEIVED' ? ['complete-inspection'] : data.status === 'READY_TO_COMPLETE' ? ['complete'] : []
 const selection = data.replacements.flatMap(i => (lots[i.storeProductId] ?? []).map(l => ({ replacementItemId: i.id, inventoryLotId: l.id, baseQuantity: picks[`${i.id}:${l.id}`] ?? 0 }))).filter(p => p.baseQuantity > 0)
 const lotCapacity = (item: Exchange['replacements'][number], lot: StockLot) => {
  if (!lot.packaging) return lot.quantityAvailable
  if (!lot.packaging.confirmed) return 0
  if (item.productPackagingId === lot.packaging.packagingId) return (lot.packaging.availableWholePackageCount ?? 0) * lot.packaging.conversionToBase
  return item.baseQuantity === item.quantity ? lot.packaging.availableLooseBaseQuantity ?? 0 : 0
 }
 const validLots = data.replacements.length > 0 && data.replacements.every(i => selection.filter(p => p.replacementItemId === i.id).reduce((sum, p) => sum + p.baseQuantity, 0) === i.baseQuantity)
  && selection.every(p => {
   const item = data.replacements.find(i => i.id === p.replacementItemId)!
   const lot = lots[item.storeProductId]?.find(l => l.id === p.inventoryLotId)
   return Number.isSafeInteger(p.baseQuantity) && !!lot && p.baseQuantity <= lotCapacity(item, lot)
    && (item.productPackagingId !== lot.packaging?.packagingId || p.baseQuantity % lot.packaging.conversionToBase === 0)
  }) && selection.every(p => selection.filter(s => s.inventoryLotId === p.inventoryLotId).reduce((n, s) => n + s.baseQuantity, 0)
   <= (Object.values(lots).flat().find(l => l.id === p.inventoryLotId)?.quantityAvailable ?? 0))
 const reasonRequired = dialog === 'reject' || dialog === 'cancel'
 const difference = data.difference ?? 0
 const bankRefund = atHome && difference < 0 && data.refundMethod === 'BANK_TRANSFER'
 const completeBlocked = atHome ? bankRefund && !proof : !validLots
 const bankReady = refundChoice !== 'BANK_TRANSFER' || (bank.bankName.trim() !== '' && /^[0-9]{6,30}$/.test(bank.accountNumber.trim()) && bank.accountHolder.trim() !== '')
 // The exchange's return carries the pickup attempts: the same panel as a return, with the exchange's routes.
 const collectionActions: CollectionActions<Exchange> = {
  assignPickup: (member, extra) => exchangesApi.assignPickup(id, member, extra),
  cancelPickup: (why) => exchangesApi.cancelPickup(id, why),
  toDropOff: () => exchangesApi.changeMethod(id, { method: 'IN_STORE' }),
  toPickup: (pickupAddress) => exchangesApi.changeMethod(id, { method: 'AT_HOME', pickupAddress }),
  assignCode: 'EXCHANGES.APPROVE', changeCode: 'EXCHANGES.RECEIVE',
  text: {
   region: 'Lấy hàng đổi', title: 'Cách đổi hàng', methodLabel: { STORE_DROP_OFF: exchangeMethod.IN_STORE, STAFF_PICKUP: exchangeMethod.AT_HOME },
   dropOff: 'Chuyển sang đổi tại cửa hàng', dropOffConfirm: 'Đổi tại cửa hàng', dropOffDone: 'Đã chuyển sang đổi tại cửa hàng',
   toPickup: 'Chuyển sang đổi tại nhà', toPickupTitle: 'Đổi tại nhà: địa chỉ lấy hàng', toPickupDone: 'Đã chuyển sang đổi tại nhà', receiveButton: actions.receive,
  },
 }
 const panelRun = async (call: () => Promise<Exchange>) => run(call)
 const ordersBase = base.replace('/exchanges', '/orders')
 const uploadProof = async (file: File | undefined) => {
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) { setProofError('Chọn ảnh JPG, PNG hoặc WebP, tối đa 5 MB.'); return }
  setUploading(true); setError(''); setProofError(''); setProof(null)
  try { setProof({ url: (await refundsApi.uploadProof(file)).url, name: file.name }) } catch(e) { setProofError(e instanceof Error ? e.message : 'Không tải được ảnh chuyển khoản') } finally { setUploading(false) }
 }
 const openRefundDialog = () => { setRefundChoice(data.refundMethod ?? 'CASH_ON_DELIVERY'); setBank(data.refundBank ?? emptyBank); setError(''); setDialog('refund') }
 const confirm = () => {
  if (dialog === 'complete') return run(() => exchangesApi.complete(id, atHome
   ? { confirmedDifference: data.difference!, settlementReference: reference.trim() || null, refundProofUrl: bankRefund ? proof?.url : null }
   : { confirmedDifference: data.difference!, lots: selection }))
  if (dialog === 'complete-refund') return run(() => exchangesApi.completeRefund(id, { settlementReference: reference.trim(), refundProofUrl: proof!.url }))
  if (dialog === 'refund') return run(() => exchangesApi.changeMethod(id, { method: 'AT_HOME', refundMethod: refundChoice, refundBank: refundChoice === 'BANK_TRANSFER' ? { bankName: bank.bankName.trim(), accountNumber: bank.accountNumber.trim(), accountHolder: bank.accountHolder.trim() } : null }))
  return run(() => exchangesApi.action(id, dialog!, reason))
 }
 return <ExchangeDialog title={`Đổi hàng ${data.return.returnNumber}`} subtitle={oneTrip ? 'Đổi tại nhà một chuyến: tài xế giao hàng mới và nhận hàng cũ cùng lúc' : atHome ? 'Đổi tại nhà: thu hồi, kiểm tra tại cửa hàng rồi giao hàng mới' : 'Thu hồi và kiểm tra trước khi xuất sản phẩm thay thế'} busy={busy}
  footer={<div className="flex flex-wrap items-center justify-between gap-3">
   <div className="flex flex-wrap gap-2"><button type="button" className={exchangeSecondary} disabled={busy} onClick={close}>Đóng</button><button type="button" className={exchangeSecondary} disabled={busy} onClick={load}><RefreshCw size={15} aria-hidden="true" /> Làm mới</button></div>
   <div className="flex flex-wrap gap-2">{available.filter(can).map(action => <button type="button" key={action} disabled={busy || (action === 'complete-inspection' && data.return.items.some(item => item.conditionStatus === 'PENDING_INSPECTION' || requiresCompensationReview(item)))} onClick={() => { setError(''); if (action === 'complete' && data.counterInspectionPending) void run(() => exchangesApi.complete(id, { confirmedDifference: data.difference!, lots: selection })); else setDialog(action) }} className={action === 'reject' || action === 'cancel' ? exchangeDanger : exchangePrimary}>{action === 'complete' && data.counterInspectionPending ? 'Hoàn tất đổi hàng' : action === 'complete-inspection' && !atHome && !data.replacements.length ? 'Lưu kiểm tra và chọn hàng mới' : actions[action]}</button>)}</div>
  </div>}>
  {!dialog && error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
  {data.deferredCounterSettlement && <ol aria-label="Các bước đổi tại quầy" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">{['Tạo yêu cầu', 'Kiểm tra hàng cũ', 'Chọn hàng mới', 'Hoàn tất'].map((step, index) => <li key={step} className="rounded-lg border p-3" aria-current={index === (data.status === 'COMPLETED' ? 3 : data.status === 'READY_TO_COMPLETE' ? 2 : data.status === 'RECEIVED' ? 1 : 0) ? 'step' : undefined}>{index + 1}. {step}</li>)}</ol>}
  <section className={exchangeSection}>
   <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-semibold text-on-surface">Thông tin yêu cầu</h3><div className="flex flex-wrap gap-2">{atHome && <StatusBadge label={exchangeMethod.AT_HOME} />}<StatusBadge label={data.counterInspectionPending ? 'Chọn hàng mới' : data.deferredCounterSettlement && data.status === 'COMPLETED' ? 'Đã đổi hàng' : exchangeProgress(data)} /></div></div>
   <dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-on-surface-variant">Đơn hàng gốc</dt><dd className="mt-1 font-mono font-semibold text-on-surface">{data.orderNumber}</dd></div><div><dt className="text-on-surface-variant">Khách hàng</dt><dd className="mt-1 font-semibold text-on-surface">{data.return.customerName}</dd></div><div><dt className="text-on-surface-variant">Ngày yêu cầu</dt><dd className="mt-1 text-on-surface">{vnDateTime(data.createdAt)}</dd></div><div><dt className="text-on-surface-variant">Lý do đổi hàng</dt><dd className="mt-1 whitespace-pre-wrap text-on-surface">{data.reason}</dd></div></dl>
   {data.return.evidenceImageUrl && <a href={data.return.evidenceImageUrl} target="_blank" rel="noreferrer" aria-label="Mở ảnh tình trạng hàng đổi"><img src={data.return.evidenceImageUrl} alt="Ảnh tình trạng hàng đổi" className="h-40 w-40 rounded-xl border object-cover" /></a>}
   <div className="grid gap-4 rounded-lg bg-surface-container-low p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
    <div><p className="text-on-surface-variant">Giá trị hàng trả</p><p className="mt-1 font-semibold tabular-nums">{formatVnd(data.return.totalReturnAmount)}</p></div>
    <div><p className="text-on-surface-variant">Giảm công nợ</p><p className="mt-1 font-semibold tabular-nums">{formatVnd(data.return.totalDebtAdjustment)}</p></div>
    <div><p className="text-on-surface-variant">Hàng thay thế</p><p className="mt-1 font-semibold tabular-nums">{(data.deferredCounterSettlement && !data.replacements.length ? 'Chưa chọn hàng mới' : formatVnd(data.replacementAmount))}</p></div>
    <div><p className="text-on-surface-variant">Chênh lệch</p><p className={`mt-1 font-semibold ${data.difference !== null && data.difference < 0 ? 'text-rose-700' : 'text-primary'}`}>{data.counterOutstanding != null ? formatVnd(Math.abs(difference)) : data.difference === null || (data.counterInspectionPending && !data.replacements.length) ? 'Chốt sau khi chọn hàng mới' : data.difference === 0 ? 'Đổi ngang giá' : `${data.difference > 0 ? (credit ? 'Cộng vào nợ' : 'Thu thêm') : (credit ? 'Trừ nợ / hoàn' : 'Hoàn khách')} ${formatVnd(Math.abs(data.difference))}`}</p></div>
   </div>
   {data.counterOutstanding != null && (
    <p role="status" className="rounded-lg bg-surface-container-low p-3 text-sm font-semibold">
     {data.counterOutstanding === 0
      ? difference === 0 ? 'Đổi ngang giá, không phát sinh thu hoặc hoàn' : 'Đã thanh toán đủ chênh lệch'
      : difference > 0
       ? `Chờ thu ${formatVnd(data.counterOutstanding)} · Xem mục Thanh toán, đơn ${data.replacementOrderNumber}`
       : `Chờ hoàn ${formatVnd(data.counterOutstanding)} · Xem mục Hoàn tiền, phiếu ${data.return.returnNumber}`}
    </p>
   )}
   {atHome && <div className="space-y-2 rounded-lg border border-outline-variant p-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2"><p><span className="text-on-surface-variant">Nếu cửa hàng phải hoàn tiền: </span><strong>{exchangeRefundMethod[data.refundMethod ?? 'CASH_ON_DELIVERY']}</strong></p>{(data.status === 'REQUESTED' || (!oneTrip && data.status === 'APPROVED')) && can('receive') && <button type="button" className={exchangeSecondary} disabled={busy} onClick={openRefundDialog}>{actions.refund}</button>}</div>
    {data.refundBank && <dl className="grid gap-3 sm:grid-cols-3"><CopyValue label="Ngân hàng" value={data.refundBank.bankName} /><CopyValue label="Số tài khoản" value={data.refundBank.accountNumber} /><CopyValue label="Chủ tài khoản" value={data.refundBank.accountHolder} /></dl>}
    {!oneTrip && <p className="text-on-surface-variant">Nếu hàng mới đắt hơn, khách thanh toán phần chênh lệch qua payOS trong đơn thay thế.</p>}
    {oneTrip && <p className="text-on-surface-variant" data-testid="one-trip-money">
     {settlement?.originalSettlement && <><strong>{exchangeOriginal[settlement.originalSettlement]}</strong>: </>}
     {credit ? 'chênh lệch dương cộng vào nợ (đơn thay thế ghi nợ, trong hạn mức); hàng rẻ hơn thì trừ nợ đơn gốc, phần nợ không đủ trừ thì chuyển khoản.'
      : settlement?.originalSettlement === 'ONLINE' ? 'hàng đắt hơn thì khách trả qua payOS trước khi giao; rẻ hơn thì cửa hàng chuyển khoản và ghi nhận ảnh + mã giao dịch.'
      : 'hàng đắt hơn thì khách trả qua payOS trước khi giao; rẻ hơn thì hoàn tiền mặt qua tài xế (khách ký nhận) hoặc chuyển khoản.'}
    </p>}
    {oneTrip && settlement?.paymentDueAt && data.status === 'APPROVED' && payOsDue(data) > 0 && <p className="text-amber-800" data-testid="one-trip-due">Hạn khách thanh toán chênh lệch: <strong>{vnDateTime(settlement.paymentDueAt)}</strong>. Quá hạn, yêu cầu và đơn thay thế tự hủy.</p>}
   </div>}
   {oneTrip && settlement?.doorDecidedByName && <div data-testid="door-result" className={`space-y-1 rounded-lg border p-4 text-sm ${data.status === 'COMPLETED' ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}>
    <p className="font-semibold">{data.status === 'COMPLETED' ? 'Đã đổi tại nhà' : 'Không đổi được tại nhà'}</p>
    <p>Người kiểm tra qua video: <strong>{settlement.doorDecidedByName}</strong></p>
    {settlement.doorFailureReason && <p>Lý do: {settlement.doorFailureReason}</p>}
    {settlement.doorProofUrl && <a className="text-emerald-700 underline" href={settlement.doorProofUrl} target="_blank" rel="noreferrer">Ảnh hàng cũ</a>}
    {data.status !== 'COMPLETED' && <p className="text-on-surface-variant">Đơn thay thế đã hủy; khoản payOS khách đã trả (nếu có) chờ chuyển khoản hoàn ở mục Hoàn tiền.</p>}
   </div>}
   {oneTrip && transferDue > 0 && <p data-testid="transfer-due" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Cửa hàng còn phải chuyển khoản hoàn <strong>{formatVnd(transferDue)}</strong> cho khách.</p>}
  </section>
  {!oneTrip && data.return.collection && (atHome || data.status === 'REQUESTED' || data.status === 'APPROVED') && <ReturnCollectionPanel<Exchange> ret={data.return as unknown as SalesReturn} busy={busy} run={panelRun} actions={collectionActions} />}
  <section className={exchangeSection}>
   <h2 className="font-semibold text-on-surface">Hàng thu hồi — {data.return.returnNumber}</h2>
   {data.return.items.map((item, index) => <div key={item.id} className="space-y-3 rounded-lg border border-outline-variant p-4">
    <div className="flex flex-wrap justify-between gap-2 text-sm"><p className="font-semibold">{data.originalItems.find(original => original.orderItemId === item.orderItemId)?.productName ?? `Dòng ${index + 1}`}</p><p className="tabular-nums">{item.returnedBaseQuantity} đơn vị cơ sở · {formatVnd(item.returnValue)}</p></div>
    <p className="text-sm text-on-surface-variant">{conditions[item.conditionStatus] ?? 'Chưa kiểm tra'}{item.inspectionNote && ` · ${item.inspectionNote}`}</p>
    {item.conditionStatus !== 'PENDING_INSPECTION' && item.inventoryDisposition === 'NONE' && <p className="text-sm text-rose-700">Dòng bị từ chối: không giảm nợ, hoàn tiền hoặc bù trừ hàng mới.</p>}
    {data.status === 'RECEIVED' && can('inspect') && <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
     {requiresCompensationReview(item) && <p className="text-xs text-amber-700 sm:col-span-2">Cần kiểm tra lại theo chính sách mới trước khi chốt.</p>}
     <label className="space-y-1.5 text-sm font-medium">Tình trạng hàng<Select aria-label={`Tình trạng hàng thu hồi dòng ${index + 1}`} className={input} value={inspections[item.id]?.condition ?? ''} onChange={event => setInspections({ ...inspections, [item.id]: { condition: event.target.value, note: inspections[item.id]?.note ?? '' } })}><option value="">Chọn tình trạng</option>{Object.entries(conditions).map(([value,label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
     <label className="space-y-1.5 text-sm font-medium">Ghi chú kiểm tra<input aria-label={`Ghi chú kiểm tra dòng ${index + 1}`} className={input} placeholder="Ghi nhận tình trạng thực tế" maxLength={1000} value={inspections[item.id]?.note ?? ''} onChange={event => setInspections({ ...inspections, [item.id]: { condition: inspections[item.id]?.condition ?? '', note: event.target.value } })} /></label>
     {inspections[item.id]?.condition === 'STORE_FAULT' && !inspections[item.id].note.trim() && <p className="text-xs text-amber-700 sm:col-span-2">Bắt buộc ghi rõ lỗi thuộc cửa hàng.</p>}
     <div className="flex justify-end sm:col-span-2"><button type="button" className={exchangeSecondary} disabled={!inspections[item.id]?.condition || (inspections[item.id]?.condition === 'STORE_FAULT' && !inspections[item.id].note.trim())} onClick={() => run(() => exchangesApi.inspect(id, item.id, inspections[item.id].condition, inspections[item.id].note))}><Check size={16} aria-hidden="true" /> Lưu kiểm tra</button></div>
    </fieldset>}
   </div>)}
  </section>
  <section className={exchangeSection}>
   <h2 className="font-semibold text-on-surface">Hàng thay thế</h2>
   {data.counterInspectionPending && can('complete') && <CounterReplacementPicker exchange={data} busy={busy} save={lines => run(() => exchangesApi.setCounterReplacements(id, lines))} />}
   {data.counterInspectionPending && <p className="rounded-lg bg-surface-container-low p-3 text-sm">Hàng cũ đủ điều kiện sẽ nhập lại lô khi hoàn tất. Chênh lệch chỉ được hiển thị để cửa hàng theo dõi; ghi nhận thu thêm hoặc hoàn khách sau ở mục Thanh toán / Hoàn tiền.</p>}
   {atHome && data.status === 'READY_TO_COMPLETE' && <p className="text-sm text-on-surface-variant">Đổi tại nhà: hàng mới được giao tới địa chỉ lấy hàng. Kho giữ lô theo hạn dùng gần nhất khi xác nhận đơn thay thế; có thể đổi lô trên phiếu giao trước khi xuất.</p>}
   {data.replacements.map(item => <div key={item.id} className="space-y-3 rounded-lg border border-outline-variant p-4">
    <div className="flex flex-wrap justify-between gap-2 text-sm"><p className="font-semibold">{item.productName} · {item.packagingName} × {item.quantity}</p><p className="font-semibold tabular-nums">{formatVnd(item.lineTotal)}</p></div>
    <p className="text-sm text-on-surface-variant">Cần xuất {item.baseQuantity} đơn vị cơ sở</p>
    {data.status === 'READY_TO_COMPLETE' && !atHome && can('complete') && <fieldset disabled={busy} className="space-y-3 border-t border-outline-variant pt-3">
     <legend className="text-sm font-medium">Xác nhận lô thực tế giao khách</legend>
     {lots[item.storeProductId] === undefined ? <p className="text-sm text-on-surface-variant">Đang tải lô khả dụng...</p> : !lots[item.storeProductId].length ? <p className="text-sm text-amber-800">Không có lô khả dụng. Kiểm tra tồn kho rồi làm mới.</p> : lots[item.storeProductId].map(lot => <label className="grid items-center gap-2 text-sm sm:grid-cols-[1fr_140px]" key={lot.id}>
      <span>Lô {lot.lotNumber ?? 'không mã'}<span className="mt-0.5 block text-xs text-on-surface-variant">HSD {lot.expiryDate ?? 'không có'} · Khả dụng cho quy cách này: {lotCapacity(item, lot)} đơn vị cơ sở</span></span>
      <input aria-label={`Số lượng xuất ${item.productName}, lô ${lot.lotNumber ?? 'không mã'}`} className={`${input} text-right tabular-nums`} type="number" min="0" max={Math.min(lotCapacity(item, lot), item.baseQuantity)} step={item.productPackagingId === lot.packaging?.packagingId ? lot.packaging.conversionToBase : 1} disabled={lotCapacity(item, lot) === 0} value={picks[`${item.id}:${lot.id}`] ?? 0} onChange={event => setPicks({ ...picks, [`${item.id}:${lot.id}`]: Math.max(0, Math.floor(Number(event.target.value))) })} />
     </label>)}
     <p className="text-sm text-on-surface-variant">Đã chọn: {selection.filter(pick => pick.replacementItemId === item.id).reduce((sum, pick) => sum + pick.baseQuantity, 0)} / {item.baseQuantity} đơn vị cơ sở</p>
    </fieldset>}
   </div>)}
  </section>
  {oneTrip && data.replacement && data.status === 'APPROVED' && <section className={exchangeSection} data-testid="one-trip-order">
   <h2 className="font-semibold text-on-surface">Đơn thay thế — {data.replacement.orderNumber}</h2>
   <p className="text-sm">Trạng thái <strong>{data.replacement.orderStatus}</strong>{payOsDue(data) > 0 && <> · khách còn phải trả <strong>{formatVnd(payOsDue(data))}</strong> qua payOS</>}{isCreditOriginal(data) && (data.difference ?? 0) > 0 && <> · chênh lệch <strong>{formatVnd(data.difference ?? 0)}</strong> cộng vào nợ khi đổi xong</>}</p>
   <p className="text-sm text-on-surface-variant">{payOsDue(data) > 0 ? 'Khi khách thanh toán xong, xác nhận đơn rồi tạo phiếu giao.' : 'Tạo phiếu giao và phân công tài xế. Khi giao, tài xế gọi video để chủ cửa hàng hoặc nhân viên bán hàng kiểm tra hàng cũ: đạt hết thì đổi, có món không đạt thì không đổi và mang hàng mới về.'}</p>
   {has('ORDERS.READ') && <button type="button" className={exchangeSecondary} onClick={() => navigate(`${ordersBase}?open=${data.replacement!.orderId}`)}>Mở đơn thay thế</button>}
  </section>}
  {data.replacementOrderId && (!oneTrip || data.status === 'COMPLETED') && <section className={exchangeSection}>
   <h2 className="font-semibold text-on-surface">Chứng từ hoàn tất</h2>{data.deferredCounterSettlement && <p className="text-sm text-on-surface-variant">Đã hoàn tất giao hàng đổi. Phần chênh lệch được theo dõi riêng tại mục Thanh toán / Hoàn tiền, không tự ghi nhận đã thu hoặc đã hoàn khách.</p>}<dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-on-surface-variant">Đơn thay thế</dt><dd className="mt-1 font-mono font-semibold">{data.replacementOrderNumber}</dd></div>{!data.deferredCounterSettlement && <div><dt className="text-on-surface-variant">Tham chiếu quyết toán</dt><dd className="mt-1 break-words">{data.settlementReference}</dd></div>}</dl>
   {atHome && data.replacement && <div className="space-y-2 rounded-lg bg-surface-container-low p-4 text-sm">
    <p>Đơn thay thế giao tận nơi · trạng thái <strong>{data.replacement.orderStatus}</strong>{payOsDue(data) > 0 && <> · khách còn phải trả <strong>{formatVnd(payOsDue(data))}</strong> (payOS trong ứng dụng)</>}</p>
    <p className="text-on-surface-variant">{payOsDue(data) > 0 ? 'Khi khách thanh toán xong, xác nhận đơn rồi tạo phiếu giao.' : data.replacement.orderStatus === 'COMPLETED' ? 'Đã giao hàng mới cho khách.' : 'Tạo phiếu giao và phân công tài xế ở trang đơn hàng.'}</p>
    {has('ORDERS.READ') && <button type="button" className={exchangeSecondary} onClick={() => navigate(`${ordersBase}?open=${data.replacement!.orderId}`)}>Mở đơn thay thế</button>}
   </div>}
   {has('INVOICES.READ') && <button type="button" disabled={busy} className={exchangeSecondary} onClick={() => setShowInvoice(true)}>Xem / lập hóa đơn đơn thay thế</button>}
   {data.return.refunds.map(refund => <p key={refund.id} className="text-sm">{refund.refundNumber}: <strong>{formatVnd(refund.amount)}</strong> · {refundLabel(refund.refundMethod, refund.status)}{refund.proofFileUrl && <> · <a className="text-emerald-700 underline" href={refund.proofFileUrl} target="_blank" rel="noreferrer">{refund.refundMethod === 'CASH' ? 'Chữ ký người nhận' : 'Ảnh chuyển khoản'}</a></>}</p>)}
  </section>}
  <section className={exchangeSection}><h2 className="font-semibold text-on-surface">Lịch sử đổi hàng</h2><ol className="space-y-3">{data.history.map((history,index) => <li key={index} className="border-l-2 border-outline-variant pl-3 text-sm"><p className="font-medium text-on-surface">{historyLabels[history.action] ?? history.action}</p><p className="mt-1 text-xs text-on-surface-variant">{vnDateTime(history.occurredAt)}{history.actorName && ` · ${history.actorName}`}</p>{history.reason && <p className="mt-1 whitespace-pre-wrap text-on-surface-variant">{history.reason}</p>}</li>)}</ol></section>
  {showInvoice && data.replacementOrderId && <OrderInvoiceModal orderId={data.replacementOrderId} onClose={() => setShowInvoice(false)} />}
  <ConfirmModal open={dialog !== null} title={dialog === 'complete-refund' ? 'Ghi nhận hoàn tiền' : actions[dialog ?? ''] ?? ''} confirmLabel={dialog === 'complete-refund' ? 'Xác nhận đã hoàn tiền' : 'Xác nhận'} busy={busy || uploading} tone={reasonRequired ? 'danger' : 'primary'} onClose={() => { setDialog(null); setReason(''); setProof(null); setProofError(''); setError('') }} confirmDisabled={(reasonRequired && !reason.trim()) || (dialog === 'complete' && completeBlocked) || (dialog === 'complete-refund' && !proof) || (dialog === 'refund' && !bankReady)} onConfirm={() => void confirm()}>
   {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
   {reasonRequired && <label className="block space-y-1.5 text-sm font-medium">Lý do<textarea className={input} maxLength={1000} rows={3} value={reason} onChange={event => setReason(event.target.value)} /></label>}
   {dialog === 'complete' && !atHome && <div className="space-y-4 text-sm"><p>{data.difference === 0 ? 'Đổi ngang giá.' : credit && data.difference! > 0 ? `Chênh lệch ${formatVnd(data.difference!)} cộng vào nợ của khách (đơn thay thế ghi nợ, trong hạn mức).` : credit ? `Giá trị hàng trả còn dư ${formatVnd(-data.difference!)}: trừ vào nợ đơn gốc trước, phần còn lại hoàn tiền mặt.` : `${data.difference! > 0 ? 'Xác nhận đã thu thêm' : 'Xác nhận đã hoàn khách'} ${formatVnd(Math.abs(data.difference!))} bằng tiền mặt.`}</p><p className="text-on-surface-variant">Hàng mới sẽ được xuất theo các lô đã chọn.</p>{!validLots && <p className="text-rose-700">Chọn đủ số lượng lô thực tế cho từng sản phẩm trước khi xác nhận.</p>}</div>}
   {dialog === 'complete' && atHome && <div className="space-y-4 text-sm">
    {difference > 0 && <p>Hàng mới đắt hơn: khách thanh toán <strong>{formatVnd(difference)}</strong> qua payOS trong đơn thay thế. Đơn chờ thanh toán; sau đó xác nhận đơn và tạo phiếu giao.</p>}
    {difference === 0 && <p>Đổi ngang giá. Đơn thay thế được xác nhận và giữ hàng ngay; tạo phiếu giao sau khi quyết toán.</p>}
    {difference < 0 && !bankRefund && <p>Cửa hàng hoàn <strong>{formatVnd(-difference)}</strong> tiền mặt qua tài xế: đưa tiền cho tài xế khi giao hàng mới. Tài xế giao tiền, chụp ảnh và lấy chữ ký người nhận.</p>}
    {bankRefund && <RefundTransferForm amount={-difference} bank={data.refundBank ?? null} proof={proof} uploading={uploading} busy={busy} reference={reference} onReference={setReference} onUpload={file => void uploadProof(file)} uploadError={proofError} />}
    {!bankRefund && <label className="block space-y-1.5 font-medium">{bankRefund ? 'Mã giao dịch chuyển khoản' : 'Mã tham chiếu (tùy chọn, mặc định là số đơn thay thế)'}<input className={input} maxLength={200} value={reference} onChange={event => setReference(event.target.value)} /></label>}
    {bankRefund && !proof && <p className="text-rose-700">Cần ảnh chuyển khoản trước khi xác nhận. Mã giao dịch không bắt buộc.</p>}
   </div>}
   {dialog === 'refund' && <div className="space-y-4 text-sm">
    <label className="block space-y-1.5 font-medium">Cách hoàn tiền<Select aria-label="Cách hoàn tiền" className={input} value={refundChoice} onChange={event => setRefundChoice(event.target.value as ExchangeRefundMethod)}>{Object.entries(exchangeRefundMethod).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></label>
    {refundChoice === 'BANK_TRANSFER' && <div className="grid gap-3 sm:grid-cols-3">
     <label className="block space-y-1.5 font-medium">Ngân hàng<input className={input} maxLength={100} value={bank.bankName} onChange={event => setBank({ ...bank, bankName: event.target.value })} /></label>
     <label className="block space-y-1.5 font-medium">Số tài khoản<input className={input} inputMode="numeric" maxLength={30} value={bank.accountNumber} onChange={event => setBank({ ...bank, accountNumber: event.target.value.replace(/\D/g, '') })} /></label>
     <label className="block space-y-1.5 font-medium">Chủ tài khoản<input className={input} maxLength={150} value={bank.accountHolder} onChange={event => setBank({ ...bank, accountHolder: event.target.value })} /></label>
    </div>}
   </div>}
   {dialog === 'complete-refund' && <RefundTransferForm amount={transferDue} bank={data.refundBank ?? null} proof={proof} uploading={uploading} busy={busy} reference={reference} onReference={setReference} onUpload={file => void uploadProof(file)} uploadError={proofError} />}
   {dialog === 'approve' && oneTrip && <p className="text-sm text-on-surface-variant">Duyệt sẽ kiểm tra tồn kho{credit ? ' và hạn mức tín dụng' : ''}, rồi tạo đơn thay thế giao tận nơi. {(data.difference ?? 0) > 0 && !credit ? 'Khách có 3 ngày để thanh toán chênh lệch qua payOS.' : 'Đơn được xác nhận và giữ hàng ngay.'}</p>}
   {dialog === 'complete-inspection' && <p className="text-sm text-on-surface-variant">Chỉ hàng còn bán được hoặc lỗi cửa hàng được giảm nợ và bù trừ tiền đổi hàng. Hàng còn bán được nhập lại lô cũ; các dòng bị từ chối không nhập kho, không bù trừ hay hoàn tiền. Nếu tất cả dòng bị từ chối, yêu cầu đổi kết thúc và không giao hàng mới.</p>}
  </ConfirmModal>
 </ExchangeDialog>
}
