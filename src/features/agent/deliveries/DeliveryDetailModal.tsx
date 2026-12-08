import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import Select from '@/components/ui/Select'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import { lazy, Suspense, useEffect, useState } from 'react'
import { MapPin, Package, Truck, UserCircle, CheckCircle, XCircle, AlertTriangle, Image as ImageIcon, Route } from 'lucide-react'
import DetailModal from '@/components/ui/DetailModal'
import StatusBadge from '@/components/ui/StatusBadge'
import { useToast } from '@/context/ToastContext'
import { ApiError } from '@/api/client'
import {
  deliveriesApi,
  type DeliveryIncident,
  type DeliveryItem,
  type DeliveryResponse,
  type GeoPoint,
  type ResolutionType,
} from '@/api/deliveriesApi'
import { ordersApi } from '@/api/ordersApi'
import { staffApi, type StaffResponse } from '@/api/staffApi'
import { formatAddress } from '@/utils/address'
import {
  ATTEMPT_STATUS_LABEL,
  DELIVERY_STATUS_LABEL,
  DISPATCHABLE_DELIVERY_STATUSES,
  EDITABLE_DELIVERY_STATUSES,
  FAILURE_REASON_LABEL,
  NOTE_REQUIRED_RESOLUTIONS,
  RESOLUTION_TYPE_LABEL,
  WRITE_OFF_INCIDENT_TYPES,
  allowedResolutions,
  formatDate,
  formatDateTime,
  labelOf,
  openAllocationQuantity,
  ATTEMPT_REASON_LABEL,
} from '@/utils/deliveryLabels'
import EditDeliveryLotsModal from './EditDeliveryLotsModal'
import WriteOffIncidentModal from './WriteOffIncidentModal'

// Leaflet is loaded only when a position is shown (F2.8).
const AttemptLocation = lazy(() => import('./AttemptLocation'))

interface DeliveryDetailModalProps {
  deliveryId: string | null
  onClose: () => void
  /** Called after any change so the list can refresh its row. */
  onChanged: () => void
}

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback)

// Q4 + Q5 of FE_GUIDE_FLOW_2: assign, swap lots, dispatch, cancel attempt / delivery, resolve incidents.
export default function DeliveryDetailModal({ deliveryId, onClose, onChanged }: DeliveryDetailModalProps) {
  const { showToast } = useToast()
  const [delivery, setDelivery] = useState<DeliveryResponse | null>(null)
  const [incidents, setIncidents] = useState<DeliveryIncident[]>([])
  const [storeProductIds, setStoreProductIds] = useState<Record<string, string>>({})
  const [drivers, setDrivers] = useState<StaffResponse[]>([])
  // GET /api/staff currently answers 403 for SALES_STAFF, so they cannot pick a driver.
  const [driversForbidden, setDriversForbidden] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)

  const [selectedDriverId, setSelectedDriverId] = useState('')
  const [editingItem, setEditingItem] = useState<DeliveryItem | null>(null)
  const [cancelTarget, setCancelTarget] = useState<'delivery' | 'attempt' | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [resolvingIncident, setResolvingIncident] = useState<DeliveryIncident | null>(null)
  const [resolutionType, setResolutionType] = useState<ResolutionType>('RETRY_DELIVERY')
  const [resolutionNote, setResolutionNote] = useState('')
  const [writingOffIncident, setWritingOffIncident] = useState<DeliveryIncident | null>(null)
  // Finished attempts whose route is shown (F2.8).
  const [shownRoutes, setShownRoutes] = useState<Record<string, boolean>>({})

  useEffect(() => {
    staffApi
      .getStaff({ role: 'DELIVERY_STAFF', status: 'ACTIVE', pageSize: 100 })
      .then((data) => setDrivers(data.items || []))
      .catch((err) => {
        setDrivers([])
        setDriversForbidden(err instanceof ApiError && err.status === 403)
      })
  }, [])

  const load = async (id: string, silent = false) => {
    if (!silent) setIsLoading(true)
    try {
      const [data, incidentData] = await Promise.all([
        deliveriesApi.getDeliveryDetail(id),
        deliveriesApi.getIncidents(id).catch((): DeliveryIncident[] => []),
      ])
      setDelivery(data)
      setIncidents(incidentData)
      // A background reload must not undo a driver picked but not saved yet.
      setSelectedDriverId((picked) => (silent && picked ? picked : data.assignedTo?.userId ?? ''))
      // Delivery lines have no storeProductId; the order line has it (needed to list lots for "Đổi lô").
      ordersApi
        .getById(data.orderId)
        .then((order) => setStoreProductIds(Object.fromEntries(order.items.map((i) => [i.id, i.storeProductId]))))
        .catch(() => { if (!silent) setStoreProductIds({}) })
    } catch (err) {
      if (silent) return
      showToast(errorText(err, 'Không thể lấy chi tiết phiếu giao'), 'error')
      onClose()
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (deliveryId) {
      setDelivery(null)
      load(deliveryId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryId])

  // The driver app moves the slip along while the store is looking at it.
  useAutoRefresh(() => (deliveryId && delivery && !isProcessing && !editingItem && !resolvingIncident && !writingOffIncident ? load(deliveryId, true) : undefined))

  /** Runs a mutation, then reloads the delivery (or takes the returned one) and notifies the list. */
  const run = async (action: () => Promise<DeliveryResponse | unknown>, success: string, fallback: string) => {
    if (!delivery) return false
    setIsProcessing(true)
    try {
      const result = await action()
      showToast(success, 'success')
      if (result && typeof result === 'object' && 'deliveryNumber' in result) {
        setDelivery(result as DeliveryResponse)
        deliveriesApi.getIncidents(delivery.id).then(setIncidents).catch(() => { })
      } else {
        await load(delivery.id)
      }
      onChanged()
      return true
    } catch (err) {
      showToast(errorText(err, fallback), 'error')
      // 409: someone else changed the delivery meanwhile → show the fresh state.
      if (err instanceof ApiError && (err.status === 409 || err.status === 404)) load(delivery.id)
      return false
    } finally {
      setIsProcessing(false)
    }
  }

  const activeAttempt = delivery?.attempts.find((a) => a.status === 'IN_PROGRESS') ?? null
  const isEditable = delivery ? EDITABLE_DELIVERY_STATUSES.includes(delivery.status) : false
  const canDispatch = delivery ? DISPATCHABLE_DELIVERY_STATUSES.includes(delivery.status) && !!delivery.assignedTo : false
  const canCancelDelivery = delivery ? !['DELIVERED', 'CANCELLED'].includes(delivery.status) && !activeAttempt : false
  // FLOW_2 §8: dispatch waits while an incident is OPEN, or while a line holds fewer allocated units than it still owes.
  const hasOpenIncident = incidents.some((i) => i.status === 'OPEN')
  const shortItems = delivery
    ? delivery.items.filter(
      (i) => i.remainingBaseQuantity > 0 && i.allocations.reduce((s, a) => s + openAllocationQuantity(a), 0) < i.remainingBaseQuantity,
    )
    : []
  const dispatchBlocked = hasOpenIncident || shortItems.length > 0
  const resolutionChoices = delivery && resolvingIncident ? allowedResolutions(resolvingIncident.incidentType, delivery) : []
  const noteMissing = NOTE_REQUIRED_RESOLUTIONS.includes(resolutionType) && !resolutionNote.trim()

  const openResolve = (incident: DeliveryIncident) => {
    if (!delivery) return
    setResolvingIncident(incident)
    setResolutionType(allowedResolutions(incident.incidentType, delivery)[0])
    setResolutionNote('')
  }

  const handleAssign = () =>
    run(
      () => deliveriesApi.assignDriver(delivery!.id, { assignedToUserId: selectedDriverId }),
      'Phân công tài xế thành công',
      'Lỗi phân công tài xế',
    )

  const handleDispatch = () =>
    run(() => deliveriesApi.dispatchDelivery(delivery!.id), 'Đã xuất phát — tài xế có thể bắt đầu giao', 'Lỗi xuất phát')

  const handleConfirmCancel = async () => {
    if (!delivery || !cancelReason.trim()) return
    const ok =
      cancelTarget === 'attempt' && activeAttempt
        ? await run(
          () => deliveriesApi.cancelAttempt(delivery.id, activeAttempt.id, { reason: cancelReason.trim() }),
          'Đã hủy lần giao đang chạy',
          'Lỗi hủy lần giao',
        )
        : await run(
          () => deliveriesApi.cancelDelivery(delivery.id, { reason: cancelReason.trim() }),
          'Đã hủy phiếu giao',
          'Lỗi hủy phiếu giao',
        )
    if (ok) {
      setCancelTarget(null)
      setCancelReason('')
    }
  }

  const handleResolve = async () => {
    if (!delivery || !resolvingIncident) return
    const ok = await run(
      () =>
        deliveriesApi.resolveIncident(delivery.id, resolvingIncident.id, {
          resolutionType,
          resolutionNote: resolutionNote.trim() || undefined,
          relatedStockMovementId: null,
        }),
      'Đã xử lý sự cố',
      'Lỗi xử lý sự cố',
    )
    if (ok) {
      setResolvingIncident(null)
      setResolutionNote('')
    }
  }

  return (
    <>
      <DetailModal open={deliveryId !== null} onClose={onClose} widthClassName="max-w-2xl">
        {!delivery ? (
          <ModalLayout bodyClassName="space-y-4">{isLoading ? 'Đang tải chi tiết...' : ''}
          </ModalLayout>
        ) : (
          <ModalLayout header={<div className="">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono font-bold text-sm text-slate-900">{delivery.deliveryNumber}</span>
              <StatusBadge label={labelOf(DELIVERY_STATUS_LABEL, delivery.status)} />
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Đơn gốc: <span className="font-mono font-medium text-slate-700">{delivery.orderNumber}</span>
              {' · '}Tạo lúc {formatDateTime(delivery.createdAt)}
            </div>
            {delivery.cancelReason && (
              <div className="text-xs text-rose-600 mt-1">Lý do hủy: {delivery.cancelReason}</div>
            )}
          </div>} footer={<div className="flex w-full flex-col flex-nowrap! items-stretch! justify-start! gap-3">
            {delivery.status === 'OUT_FOR_DELIVERY' && (
              <div className="bg-amber-50 text-amber-800 border border-amber-200 rounded-lg p-3 text-sm flex items-start gap-2">
                <Truck size={18} className="shrink-0 mt-0.5 text-amber-600" />
                <div>
                  <div className="font-bold">{activeAttempt ? `Đang giao (lần ${activeAttempt.attemptNumber})` : 'Đã xuất phát'}</div>
                  <div className="text-xs mt-0.5 opacity-90">
                    {activeAttempt ? 'Tài xế đang trên đường giao hàng.' : 'Chờ tài xế bấm bắt đầu giao trên ứng dụng.'}
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
              {isEditable && (
                <div className="w-full sm:flex-1 sm:min-w-[280px]">
                  <label htmlFor="driver-select" className="text-xs font-bold text-slate-700 block mb-1">Phân công tài xế</label>
                  <div className="flex items-center gap-2">
                    <Select
                      id="driver-select"
                      className="min-w-0 flex-1 h-10! min-h-10! py-0! px-3 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary bg-white"
                      value={selectedDriverId}
                      onChange={(e) => setSelectedDriverId(e.target.value)}
                      disabled={isProcessing}
                    >
                      <option value="">-- Chọn tài xế --</option>
                      {drivers.map((d) => (
                        <option key={d.id} value={d.id}>{d.fullName}{d.phoneNumber ? ` · ${d.phoneNumber}` : ''}</option>
                      ))}
                    </Select>
                    <PermissionAction codes={["DELIVERIES.ASSIGN"]}><button
                      type="button"
                      className="shrink-0 px-4 h-10 bg-slate-800 text-white hover:bg-slate-900 font-medium rounded-lg text-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-1 whitespace-nowrap"
                      onClick={handleAssign}
                      disabled={!selectedDriverId || isProcessing || delivery.assignedTo?.userId === selectedDriverId}
                    >
                      <UserCircle size={16} />
                      Lưu
                    </button></PermissionAction>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                {canDispatch && (
                  <PermissionAction codes={["DELIVERIES.DISPATCH"]}><button
                    type="button"
                    className="flex-1 sm:flex-none shrink-0 px-5 h-10 bg-primary text-on-primary hover:bg-primary/90 font-bold rounded-lg text-sm transition-colors flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-50"
                    onClick={handleDispatch}
                    disabled={isProcessing || dispatchBlocked}
                  >
                    <CheckCircle size={18} />
                    {delivery.status === 'ASSIGNED' ? 'Xuất kho & đi giao' : 'Xuất phát lại'}
                  </button></PermissionAction>
                )}
                {activeAttempt && (
                  <PermissionAction codes={['DELIVERY_ATTEMPTS.CANCEL']}><button
                    type="button"
                    className="flex-1 sm:flex-none shrink-0 px-4 h-10 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 text-sm font-medium flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
                    onClick={() => setCancelTarget('attempt')}
                    disabled={isProcessing}
                  >
                    <XCircle size={16} /> Hủy lần giao đang chạy
                  </button></PermissionAction>
                )}
                {canCancelDelivery && (
                  <PermissionAction codes={['DELIVERIES.CANCEL']}><button
                    type="button"
                    className="flex-1 sm:flex-none shrink-0 px-4 h-10 rounded-lg border border-rose-300 text-rose-700 hover:bg-rose-50 text-sm font-medium flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
                    onClick={() => setCancelTarget('delivery')}
                    disabled={isProcessing}
                  >
                    <XCircle size={16} /> Hủy phiếu giao
                  </button></PermissionAction>
                )}
              </div>
            </div>

            {isEditable && driversForbidden ? (
              <p className="text-xs text-amber-700">Tài khoản này chưa được cấp quyền xem danh sách tài xế. Nhờ Đại lý phân công.</p>
            ) : isEditable && drivers.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa có tài xế đang hoạt động.</p>
            ) : null}
            {isEditable && !delivery.assignedTo && (
              <p className="text-xs text-slate-500">Phân công tài xế trước khi xuất phát.</p>
            )}
            {canDispatch && hasOpenIncident && (
              <p className="text-xs text-amber-700">Còn sự cố chưa xử lý: xử lý sự cố bên dưới rồi mới xuất phát được.</p>
            )}
            {canDispatch && shortItems.length > 0 && (
              <p className="text-xs text-amber-700">
                Phiếu đang thiếu hàng ({shortItems.map((i) => i.productName).join(', ')}): bấm "Đổi lô" để chọn đủ hàng, hoặc hủy phiếu.
              </p>
            )}
          </div>} bodyClassName="space-y-4"><div className="p-4 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Người nhận</span>
                <div className="text-sm font-bold text-slate-900 mt-1">{delivery.deliveryAddress?.recipientName || '--'}</div>
                <div className="text-xs text-slate-600 mt-0.5">{delivery.deliveryAddress?.recipientPhone || '--'}</div>
                <div className="text-sm text-slate-700 mt-1 flex items-start gap-1">
                  <MapPin size={14} className="mt-0.5 shrink-0 text-slate-400" />
                  <span>{formatAddress(delivery.deliveryAddress) || '--'}</span>
                </div>
                {delivery.cashRefund && (
                  <div className={`mt-2 rounded px-2 py-1 text-xs ${delivery.cashRefund.status === 'PENDING' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
                    {delivery.cashRefund.status === 'PENDING'
                      ? `Giao kèm ${delivery.cashRefund.amount.toLocaleString('vi-VN')} đ tiền mặt hoàn khách (${delivery.cashRefund.refundNumber}): đưa tiền cho tài xế trước khi xuất phát.`
                      : `Đã giao ${delivery.cashRefund.amount.toLocaleString('vi-VN')} đ tiền mặt hoàn khách (${delivery.cashRefund.refundNumber}), có chữ ký người nhận.`}
                  </div>
                )}
              </div>
              <div className="space-y-1 text-xs text-slate-600">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Lịch trình</span>
                <div className="flex items-center gap-1"><Truck size={14} className="text-slate-400" /> Hẹn giao: {formatDateTime(delivery.scheduledAt)}</div>
                <div>Xuất phát: {formatDateTime(delivery.dispatchedAt)}</div>
                <div>Hoàn tất: {formatDateTime(delivery.completedAt)}</div>
                <div className="flex items-center gap-1 pt-1">
                  <UserCircle size={14} className="text-slate-400" />
                  Tài xế: <strong className="text-slate-800">{delivery.assignedTo?.fullName ?? 'Chưa phân công'}</strong>
                  {delivery.assignedTo?.phoneNumber ? ` · ${delivery.assignedTo.phoneNumber}` : ''}
                </div>
                {delivery.note && <div className="italic">Ghi chú: {delivery.note}</div>}
              </div>
            </div><div className="p-4 border-b border-slate-200">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Mặt hàng &amp; lô xuất</span>
              <div className="space-y-3">
                {delivery.items.map((item) => (
                  <div key={item.id} className="text-sm">
                    <div className="flex justify-between items-start gap-3">
                      <div className="flex items-start gap-2">
                        <Package size={16} className="text-slate-400 mt-0.5 shrink-0" />
                        <div>
                          <div className="font-medium text-slate-900">{item.productName}</div>
                          <div className="text-xs text-slate-500">{item.packagingName} · SKU {item.sku}</div>
                        </div>
                      </div>
                      <div className="text-right text-xs text-slate-600 whitespace-nowrap">
                        <div className="font-mono font-medium text-slate-800">x{item.plannedQuantity}</div>
                        <div>Đã giao {item.deliveredBaseQuantity}/{item.plannedBaseQuantity}</div>
                      </div>
                    </div>
                    <ul className="mt-1.5 ml-6 space-y-0.5">
                      {item.allocations.map((a) => (
                        <li
                          key={a.id}
                          className={`text-xs flex justify-between ${a.status === 'RELEASED' || a.status === 'CANCELLED' ? 'text-slate-400 line-through' : 'text-slate-600'}`}
                        >
                          <span>Lô {a.lotNumber ?? a.inventoryLotId.slice(0, 8)} · HSD {formatDate(a.expiryDate)}</span>
                          <span className="font-mono">
                            {a.status === 'RELEASED' ? 'đã trả lô' : `${openAllocationQuantity(a)} chờ giao / ${a.allocatedBaseQuantity}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {isEditable && item.remainingBaseQuantity > 0 && (
                      <PermissionAction codes={['DELIVERIES.UPDATE']}><button
                        type="button"
                        className="ml-6 text-xs text-primary font-medium hover:underline mt-1"
                        onClick={() => setEditingItem(item)}
                      >
                        Đổi lô
                      </button></PermissionAction>
                    )}
                  </div>
                ))}
              </div>
            </div>{activeAttempt && (
              <div className="p-4 border-b border-slate-200" data-testid="driver-location">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Vị trí tài xế</span>
                <Suspense fallback={<div className="text-xs text-slate-500">Đang tải bản đồ…</div>}>
                  <AttemptLocation
                    deliveryId={delivery.id}
                    attemptId={activeAttempt.id}
                    live
                    destination={destinationOf(delivery)}
                    driverName={activeAttempt.attemptedBy?.fullName}
                  />
                </Suspense>
              </div>
            )}{delivery.attempts.length > 0 && (
              <div className="p-4 border-b border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Các lần giao</span>
                <ul className="space-y-2">
                  {delivery.attempts.map((a) => (
                    <li key={a.id} className="text-xs bg-slate-50 border border-slate-100 rounded-lg p-2.5">
                    <div className="flex justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-semibold text-slate-800">
                          Lần {a.attemptNumber} · {labelOf(ATTEMPT_STATUS_LABEL, a.status)}
                        </div>
                        <div className="text-slate-500">
                          {a.attemptedBy?.fullName} · {formatDateTime(a.startedAt)}
                          {a.completedAt ? ` → ${formatDateTime(a.completedAt)}` : ''}
                        </div>
                        {a.receiverName && <div>Người nhận: {a.receiverName}</div>}
                        {a.failureReasonCode && (
                          <div className="text-rose-600">Lý do: {labelOf(ATTEMPT_REASON_LABEL, a.failureReasonCode)}</div>
                        )}
                        {a.note && <div className="italic text-slate-500">"{a.note}"</div>}
                      </div>
                      <div className="shrink-0 flex flex-col items-end gap-1">
                        {a.proofImageUrl && (
                          <a href={a.proofImageUrl} target="_blank" rel="noreferrer" className="text-primary flex items-center gap-1 hover:underline">
                            <ImageIcon size={14} /> Ảnh
                          </a>
                        )}
                        {a.status !== 'IN_PROGRESS' && (
                          <button
                            type="button"
                            className="text-primary flex items-center gap-1 hover:underline"
                            onClick={() => setShownRoutes((shown) => ({ ...shown, [a.id]: !shown[a.id] }))}
                          >
                            <Route size={14} /> {shownRoutes[a.id] ? 'Ẩn đường đi' : 'Xem đường đi'}
                          </button>
                        )}
                      </div>
                    </div>
                    {shownRoutes[a.id] && (
                      <div className="mt-2">
                        <Suspense fallback={<div className="text-xs text-slate-500">Đang tải bản đồ…</div>}>
                          <AttemptLocation deliveryId={delivery.id} attemptId={a.id} live={false} destination={destinationOf(delivery)} />
                        </Suspense>
                      </div>
                    )}
                    </li>
                  ))}
                </ul>
              </div>
            )}{incidents.length > 0 && (
              <div className="p-4 border-b border-slate-200">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Sự cố giao hàng</span>
                <div className="space-y-2">
                  {incidents.map((inc) => (
                    <div key={inc.id} className={`border rounded-lg p-3 ${inc.status === 'OPEN' ? 'bg-rose-50/40 border-rose-200' : 'bg-white border-slate-200'}`}>
                      <div className="flex justify-between items-start gap-3">
                        <div className="text-xs space-y-0.5">
                          <div className="font-bold text-rose-700 text-sm">{labelOf(FAILURE_REASON_LABEL, inc.incidentType)}</div>
                          <div className="text-slate-700">{inc.description}</div>
                          {inc.affectedBaseQuantity != null && <div className="text-slate-500">Số lượng ảnh hưởng: {inc.affectedBaseQuantity}</div>}
                          <div className="text-slate-400">Báo lúc {formatDateTime(inc.reportedAt)}</div>
                          {inc.evidenceImageUrl && (
                            <a href={inc.evidenceImageUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">Xem ảnh</a>
                          )}
                          {inc.status === 'RESOLVED' ? (
                            <div className="pt-1 font-semibold text-emerald-600">
                              Đã xử lý: {labelOf(RESOLUTION_TYPE_LABEL, inc.resolutionType)}
                              {inc.resolutionNote ? ` — ${inc.resolutionNote}` : ''}
                            </div>
                          ) : (
                            <div className="pt-1 font-semibold text-amber-600">Đang chờ xử lý</div>
                          )}
                        </div>
                        {inc.status === 'OPEN' && (
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            {WRITE_OFF_INCIDENT_TYPES.includes(inc.incidentType) && (
                              <PermissionAction codes={['DELIVERY_INCIDENTS.RESOLVE', 'STOCK_ADJUSTMENTS.CREATE']}><button
                                type="button"
                                className="px-2.5 py-1 bg-rose-600 text-white hover:bg-rose-700 rounded text-xs font-medium disabled:opacity-50"
                                onClick={() => setWritingOffIncident(inc)}
                                disabled={isProcessing}
                              >
                                Xuất hủy hàng hỏng
                              </button></PermissionAction>
                            )}
                            <PermissionAction codes={['DELIVERY_INCIDENTS.RESOLVE']}><button
                              type="button"
                              className="px-2.5 py-1 bg-rose-100 text-rose-700 hover:bg-rose-200 rounded text-xs font-medium"
                              onClick={() => openResolve(inc)}
                            >
                              Xử lý
                            </button></PermissionAction>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </ModalLayout>
        )}
      </DetailModal>

      {/* Cancel delivery / attempt — reason is mandatory */}
      <DetailModal open={cancelTarget !== null} onClose={() => setCancelTarget(null)}>
        <ModalLayout header={<div className="">
          <h3 className="font-bold text-slate-900">{cancelTarget === 'attempt' ? 'Hủy lần giao đang chạy' : 'Hủy phiếu giao'}</h3>
          {cancelTarget === 'delivery' && delivery?.status === 'PARTIALLY_DELIVERED' && (
            <p className="text-xs text-slate-600 mt-1">Phần đã giao được giữ nguyên; phần chưa giao trả về đơn để lập phiếu mới.</p>
          )}
        </div>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
          <button type="button" className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg" onClick={() => setCancelTarget(null)}>
            Đóng
          </button>
          <PermissionAction codes={[cancelTarget === 'attempt' ? 'DELIVERY_ATTEMPTS.CANCEL' : 'DELIVERIES.CANCEL']}><button
            type="button"
            className="px-4 py-2 text-sm font-bold bg-rose-600 text-white hover:bg-rose-700 rounded-lg disabled:opacity-50"
            onClick={handleConfirmCancel}
            disabled={isProcessing || !cancelReason.trim()}
          >
            {isProcessing ? 'Đang xử lý...' : 'Xác nhận hủy'}
          </button></PermissionAction>
        </div>}><div className="p-4">
            <label htmlFor="cancel-reason" className="text-sm font-medium text-slate-700 block mb-1">Lý do <span className="text-rose-600">*</span></label>
            <textarea
              id="cancel-reason"
              className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary"
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Nhập lý do hủy..."
            />
          </div>
        </ModalLayout>
      </DetailModal>

      {/* Resolve incident (Q5) */}
      <DetailModal open={resolvingIncident !== null} onClose={() => setResolvingIncident(null)}>
        <ModalLayout header={<div className="">
          <h3 className="font-bold text-slate-900">Xử lý sự cố</h3>
          {resolvingIncident && <p className="text-xs text-slate-600 mt-1">{resolvingIncident.description}</p>}
        </div>} footer={<div className="flex flex-wrap items-center justify-end gap-3">
          <button type="button" className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-lg" onClick={() => setResolvingIncident(null)}>
            Hủy
          </button>
          <PermissionAction codes={["DELIVERY_INCIDENTS.RESOLVE"]}><button
            type="button"
            className="px-4 py-2 text-sm font-bold bg-primary text-on-primary hover:bg-primary/90 rounded-lg disabled:opacity-50"
            onClick={handleResolve}
            disabled={isProcessing || noteMissing}
          >
            {isProcessing ? 'Đang xử lý...' : 'Xác nhận xử lý'}
          </button></PermissionAction>
        </div>}><div className="p-4 space-y-4">
            <div>
              <label htmlFor="resolution-type" className="text-sm font-medium text-slate-700 block mb-1">Hướng giải quyết</label>
              <Select
                id="resolution-type"
                className="w-full h-10 px-3 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary"
                value={resolutionType}
                onChange={(e) => setResolutionType(e.target.value as ResolutionType)}
              >
                {resolutionChoices.map((t) => (
                  <option key={t} value={t}>{RESOLUTION_TYPE_LABEL[t]}</option>
                ))}
              </Select>
              {resolvingIncident && WRITE_OFF_INCIDENT_TYPES.includes(resolvingIncident.incidentType) && (
                <p className="mt-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 flex gap-1.5">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                  Hàng hỏng cần đổi hoặc hủy: đóng hộp này và bấm "Xuất hủy hàng hỏng" (tự lập phiếu điều chỉnh kho).
                </p>
              )}
              {resolvingIncident?.incidentType === 'DAMAGED' && (
                <p className="mt-2 text-xs text-slate-500">Hàng hỏng không được giao lại.</p>
              )}
              {delivery && delivery.status !== 'CANCELLED' && (
                <p className="mt-1 text-xs text-slate-500">Muốn "Hủy phần còn lại": hủy phiếu giao trước.</p>
              )}
            </div>
            <div>
              <label htmlFor="resolution-note" className="text-sm font-medium text-slate-700 block mb-1">
                Ghi chú xử lý{NOTE_REQUIRED_RESOLUTIONS.includes(resolutionType) && <span className="text-rose-600"> *</span>}
              </label>
              <textarea
                id="resolution-note"
                className="w-full p-3 rounded-lg border border-slate-300 text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary"
                rows={3}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="VD: Hẹn giao lại sáng mai"
              />
            </div>
          </div>
        </ModalLayout>
      </DetailModal>

      {writingOffIncident && delivery && (
        <WriteOffIncidentModal
          delivery={delivery}
          incident={writingOffIncident}
          storeProductIds={storeProductIds}
          onClose={() => setWritingOffIncident(null)}
          onSuccess={() => {
            setWritingOffIncident(null)
            load(delivery.id)
            onChanged()
          }}
        />
      )}

      {editingItem && delivery && (
        <EditDeliveryLotsModal
          open
          onClose={() => setEditingItem(null)}
          deliveryId={delivery.id}
          item={editingItem}
          storeProductId={storeProductIds[editingItem.orderItemId] ?? null}
          onSuccess={() => {
            setEditingItem(null)
            load(delivery.id)
            onChanged()
          }}
        />
      )}
    </>
  )
}

/** The delivery address on the map; null when it has no coordinates. */
function destinationOf(delivery: DeliveryResponse): GeoPoint | null {
  const { latitude, longitude } = delivery.deliveryAddress
  return latitude != null && longitude != null ? { latitude, longitude } : null
}
