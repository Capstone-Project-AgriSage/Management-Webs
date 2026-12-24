import { useAutoRefresh } from '@/hooks/useAutoRefresh'
import Select from '@/components/ui/Select'
import { appointmentError } from '@/components/ui/AppointmentInput'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import PermissionAction from '@/components/auth/PermissionAction'
import ModalLayout from '@/components/ui/ModalLayout'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Truck, CheckCircle, AlertTriangle, Image as ImageIcon, Route } from 'lucide-react'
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
import type { StaffRef } from '@/api/deliveriesApi'
import DeliveryHandoverSummary from './DeliveryHandoverSummary'
import PreparationPanel from '@/features/orders/PreparationPanel'
import type { OrderResponse } from '@/api/types'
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
  formatDateTime,
  goodsWithDriver,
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
  const [workflowOrder, setWorkflowOrder] = useState<OrderResponse | null>(null)
  const [workflowEnabled, setWorkflowEnabled] = useState(false)
  const [incidents, setIncidents] = useState<DeliveryIncident[]>([])
  const [storeProductIds, setStoreProductIds] = useState<Record<string, string>>({})
  const [drivers, setDrivers] = useState<StaffRef[]>([])
  // GET /api/staff currently answers 403 for SALES_STAFF, so they cannot pick a driver.
  const [driversForbidden, setDriversForbidden] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)

  const [schedule, setSchedule] = useState('')
  const [driverNote, setDriverNote] = useState('')
  const [selectedDriverId, setSelectedDriverId] = useState('')
  const [editingDriver, setEditingDriver] = useState(false)
  const [editingItem, setEditingItem] = useState<DeliveryItem | null>(null)
  const [cancelTarget, setCancelTarget] = useState<'delivery' | 'attempt' | 'receive' | null>(null)
  const [cancelReason, setCancelReason] = useState('')
  const [resolvingIncident, setResolvingIncident] = useState<DeliveryIncident | null>(null)
  const [resolutionType, setResolutionType] = useState<ResolutionType>('RETRY_DELIVERY')
  const [resolutionNote, setResolutionNote] = useState('')
  const [writingOffIncident, setWritingOffIncident] = useState<DeliveryIncident | null>(null)
  // Finished attempts whose route is shown (F2.8).
  const [shownRoutes, setShownRoutes] = useState<Record<string, boolean>>({})

  useEffect(() => {
    deliveriesApi.getDrivers()
      .then(setDrivers)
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
      // A background reload must preserve unsaved driver and schedule edits.
      setSelectedDriverId((picked) => (silent && picked ? picked : data.assignedTo?.userId ?? ''))
      if (!silent) {
        setEditingDriver(false)
        setSchedule(data.scheduledAt ? new Date(new Date(data.scheduledAt).getTime() - new Date(data.scheduledAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '')
        setDriverNote(data.note ?? '')
      }
      // Delivery lines have no storeProductId; the order line has it (needed to list lots for "Đổi lô").
      ordersApi
        .getById(data.orderId)
        .then((order) => {
          setStoreProductIds(Object.fromEntries(order.items.map((i) => [i.id, i.storeProductId])))
          setWorkflowOrder(order)
          setWorkflowEnabled(!data.exchange && !data.dispatchedAt && !data.issueStockMovementId && ['DRAFT','ASSIGNED'].includes(data.status) && incidentData.length === 0)
        })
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
      setWorkflowEnabled(false)
      setWorkflowOrder(null)
      load(deliveryId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryId])

  // The driver app moves the slip along while the store is looking at it.
  useAutoRefresh(() => (deliveryId && delivery && !isProcessing && !editingItem && !resolvingIncident && !writingOffIncident ? load(deliveryId, true) : undefined))

  /** Runs a mutation, then reloads the delivery (or takes the returned one) and notifies the list. */
  const run = async (action: () => Promise<DeliveryResponse | unknown>, success: string, fallback: string) => {
    if (!delivery || isProcessing) return false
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
  const statusEditable = delivery ? EDITABLE_DELIVERY_STATUSES.includes(delivery.status) : false
  const canDispatch = delivery ? (DISPATCHABLE_DELIVERY_STATUSES.includes(delivery.status) || delivery.status === 'DRAFT') && (!!delivery.assignedTo || !!selectedDriverId) : false
  const canCancelDelivery = delivery ? !['DELIVERED', 'CANCELLED'].includes(delivery.status) && !activeAttempt : false
  // FLOW_2 §8: dispatch waits while an incident is OPEN, or while a line holds fewer allocated units than it still owes.
  const hasOpenIncident = incidents.some((i) => i.status === 'OPEN')
  const shortItems = delivery
    ? delivery.items.filter(
      (i) => i.remainingBaseQuantity > 0 && i.allocations.reduce((s, a) => s + openAllocationQuantity(a), 0) < i.remainingBaseQuantity,
    )
    : []
  const isEditable = statusEditable && (!delivery?.issueStockMovementId || !!delivery.stockReturnedAt)
  const originalSchedule = delivery?.scheduledAt ? new Date(new Date(delivery.scheduledAt).getTime() - new Date(delivery.scheduledAt).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
  const scheduleError = isEditable && schedule !== originalSchedule ? appointmentError(schedule) : ''
  const withDriver = !!delivery && goodsWithDriver(delivery)
  const damagedComesBack = withDriver && incidents.some((i) => i.incidentType === 'DAMAGED' && i.resolutionType === 'RETURN_TO_STORE')
  const dispatchBlocked = hasOpenIncident || damagedComesBack || shortItems.length > 0 || !!scheduleError
  const resolutionChoices = delivery && resolvingIncident ? allowedResolutions(resolvingIncident.incidentType, delivery) : []
  const noteMissing = NOTE_REQUIRED_RESOLUTIONS.includes(resolutionType) && !resolutionNote.trim()

  // After the goods are received back the API writes off only the lot and quantity the incident itself names.
  const unnamedAfterReceipt = (inc: DeliveryIncident) => !!delivery?.stockReturnedAt && (!inc.allocationId || inc.affectedBaseQuantity == null)

  const openResolve = (incident: DeliveryIncident) => {
    if (!delivery) return
    setResolvingIncident(incident)
    setResolutionType(allowedResolutions(incident.incidentType, delivery)[0])
    setResolutionNote('')
  }

  const handleDispatch = () =>
    run(async () => {
      if (isEditable && delivery) {
        if (selectedDriverId && selectedDriverId !== delivery.assignedTo?.userId) await deliveriesApi.assignDriver(delivery.id, { assignedToUserId: selectedDriverId })
        const planned = schedule ? new Date(schedule).toISOString() : null
        if (planned !== (delivery.scheduledAt ? new Date(delivery.scheduledAt).toISOString() : null) || driverNote !== (delivery.note ?? ''))
          await deliveriesApi.updateSchedule(delivery.id, { scheduledAt: planned, note: driverNote.trim() || null })
      }
      return deliveriesApi.dispatchDelivery(delivery!.id)
    }, 'Đã xuất kho và bàn giao — chuyến giao đã bắt đầu', 'Lỗi xuất phát')

  const changeDriver = async (id: string) => {
    if (!delivery) return
    setSelectedDriverId(id)
    if (delivery.assignedTo && id && id !== delivery.assignedTo.userId) {
      const ok = await run(() => deliveriesApi.assignDriver(delivery.id, { assignedToUserId:id }), 'Đã đổi tài xế', 'Chưa đổi được tài xế')
      if (ok) setEditingDriver(false)
      else setSelectedDriverId(delivery.assignedTo.userId)
    }
  }

  const saveSchedule = () => run(() => deliveriesApi.updateSchedule(delivery!.id, {
    scheduledAt:schedule ? new Date(schedule).toISOString() : null, note:driverNote.trim() || null,
  }), 'Đã cập nhật lịch giao', 'Chưa lưu được lịch giao')

  const handleConfirmCancel = async () => {
    if (!delivery || !cancelReason.trim()) return
    const ok =
      cancelTarget === 'receive'
        ? await run(() => deliveriesApi.receiveRemainder(delivery.id, cancelReason.trim()), 'Đã kiểm nhận hàng trả về', 'Chưa nhận lại được hàng')
        : cancelTarget === 'attempt' && activeAttempt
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
      <DetailModal open={deliveryId !== null} onClose={onClose} title={workflowEnabled ? 'Chuẩn bị & giao hàng' : 'Chi tiết phiếu giao hàng'} busy={isProcessing} panelClassName={workflowEnabled ? 'pos-workflow-modal' : 'delivery-detail-panel'} widthClassName={workflowEnabled ? 'max-w-3xl' : 'max-w-2xl'}>
        {workflowEnabled && workflowOrder && delivery && delivery.id === deliveryId ? <PreparationPanel key={delivery.id} order={workflowOrder} initialDelivery={delivery} onLater={onClose} onCancelled={onClose} onBusyChange={setIsProcessing} onAssigned={d => {setDelivery(d);onChanged()}} /> : !delivery ? (
          <ModalLayout bodyClassName="space-y-4">{isLoading ? 'Đang tải chi tiết...' : ''}
          </ModalLayout>
        ) : (
          <ModalLayout header={<div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><h2 className="font-mono text-base!">{delivery.deliveryNumber}</h2><StatusBadge label={labelOf(DELIVERY_STATUS_LABEL, delivery.status)} /></div>
            <p className="text-xs text-on-surface-variant">Đơn hàng: {delivery.orderNumber}</p>
            <ol className="delivery-progress" aria-label="Tiến trình phiếu giao">
              {[delivery.assignedTo ? 'Đã phân công' : 'Phân công','Đang giao','Hoàn tất'].map((label,index) => {
                const done=index===0 ? !!delivery.assignedTo : index===1 ? !!delivery.dispatchedAt : delivery.status==='DELIVERED'
                const current=delivery.status==='DELIVERED' ? 2 : delivery.dispatchedAt ? 1 : 0
                return <li key={label} aria-current={index===current && delivery.status!=='CANCELLED' ? 'step':undefined} className={done || index===current ? 'is-active' : ''}>{done && <CheckCircle size={13} />}{label}</li>
              })}
            </ol>
            {delivery.cancelReason && <p className="text-xs text-rose-600">Lý do hủy: {delivery.cancelReason}</p>}
          </div>} footer={<div className="pos-dialog-actions">
            <RowActionsMenu triggerLabel={`Thao tác phiếu ${delivery.deliveryNumber}`} disabled={isProcessing} actions={[
              ...(activeAttempt ? [{label:'Hủy lần giao đang chạy',permissionCodes:['DELIVERY_ATTEMPTS.CANCEL'],onClick:()=>setCancelTarget('attempt'),tone:'danger' as const}] : []),
              ...(!activeAttempt && withDriver
                ? [{label:'Kiểm nhận hàng trả về kho',permissionCodes:['DELIVERIES.CANCEL'],onClick:()=>setCancelTarget('receive')}] : []),
              ...(canCancelDelivery && (!delivery.issueStockMovementId || delivery.stockReturnedAt)
                ? [{label:'Hủy phiếu giao',permissionCodes:['DELIVERIES.CANCEL'],onClick:()=>setCancelTarget('delivery'),tone:'danger' as const}] : []),
            ]} />
            <div className="flex flex-wrap justify-end gap-2 ml-auto">
              {isEditable && delivery.assignedTo && <PermissionAction codes={['DELIVERIES.ASSIGN']}><button type="button" disabled={isProcessing} onClick={()=>setEditingDriver(v=>!v)} className="rounded-lg border border-outline-variant px-3 py-2 text-sm font-semibold">{editingDriver ? 'Đóng chọn tài xế' : 'Đổi tài xế'}</button></PermissionAction>}
              {canDispatch && <PermissionAction codes={['DELIVERIES.DISPATCH']}><button type="button" onClick={handleDispatch} disabled={isProcessing || dispatchBlocked} className="flex items-center justify-center gap-2 rounded-lg bg-primary text-on-primary px-4 py-2 text-sm font-bold disabled:opacity-50">
                <Truck size={16} />{['DRAFT','ASSIGNED'].includes(delivery.status) ? 'Xuất kho & bàn giao' : 'Xuất phát lại'}
              </button></PermissionAction>}
            </div>
          </div>} bodyClassName="space-y-4">
            <DeliveryHandoverSummary key={delivery.id} delivery={delivery} editable={isEditable} busy={isProcessing} drivers={drivers}
              editingDriver={editingDriver} driverId={selectedDriverId} onDriverChange={changeDriver}
              schedule={schedule} onScheduleChange={setSchedule} note={driverNote} onNoteChange={setDriverNote} scheduleError={scheduleError}
              onSaveSchedule={saveSchedule} onResetSchedule={()=>{setSchedule(originalSchedule);setDriverNote(delivery.note ?? '')}} onChangeLots={setEditingItem} />
            {canDispatch && <p className="text-xs text-on-surface-variant">{delivery.issueStockMovementId ? 'Hàng đã xuất kho. Giao lại không xuất kho lần thứ hai.' : 'Chỉ xác nhận xuất kho khi đã bàn giao hàng thực tế cho tài xế.'}</p>}
            {delivery.status==='OUT_FOR_DELIVERY' && <div className="rounded-lg bg-primary/5 p-3 text-sm"><strong>{activeAttempt ? `Đang giao (lần ${activeAttempt.attemptNumber})` : 'Đã xuất phát'}</strong><p className="mt-1 text-xs">Tài xế đang trên đường giao hàng.</p></div>}
            {isEditable && driversForbidden && <p className="text-xs text-amber-700">Tài khoản chưa được cấp quyền phân công tài xế.</p>}
            {isEditable && !driversForbidden && !drivers.length && <p className="text-xs text-on-surface-variant">Chưa có tài xế đang hoạt động.</p>}
            {hasOpenIncident && <p className="text-xs text-amber-700">Còn sự cố chưa xử lý: xử lý sự cố trước khi xuất phát.</p>}
            {canDispatch && damagedComesBack && <p className="text-xs text-amber-700">Hàng hỏng phải mang về kho: kiểm nhận hàng trả về rồi lập phiếu giao mới.</p>}
            {canDispatch && shortItems.length>0 && <p className="text-xs text-amber-700">Phiếu đang thiếu hàng: {shortItems.map(i=>i.productName).join(', ')}. Đổi lô để chọn đủ hàng trước khi bàn giao.</p>}
            {activeAttempt && (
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
                            {WRITE_OFF_INCIDENT_TYPES.includes(inc.incidentType) && withDriver && (activeAttempt
                              ? <span className="text-xs text-slate-500">Chờ tài xế kết thúc lần giao</span>
                              : <PermissionAction codes={['DELIVERIES.CANCEL']}><button
                                type="button"
                                className="px-2.5 py-1 bg-rose-600 text-white hover:bg-rose-700 rounded text-xs font-medium disabled:opacity-50"
                                onClick={() => setCancelTarget('receive')}
                                disabled={isProcessing}
                              >
                                Nhận hàng về kho trước
                              </button></PermissionAction>)}
                            {inc.incidentType === 'DAMAGED' && unnamedAfterReceipt(inc) && (
                              <span className="text-xs text-slate-500 text-right">Sự cố chưa ghi lô và số lượng: lập phiếu điều chỉnh kho rồi bấm "Xử lý".</span>
                            )}
                            {WRITE_OFF_INCIDENT_TYPES.includes(inc.incidentType) && !withDriver && !unnamedAfterReceipt(inc) && (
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
          <h3 className="font-bold text-slate-900">{cancelTarget === 'receive' ? 'Kiểm nhận toàn bộ hàng chưa giao trả về' : cancelTarget === 'attempt' ? 'Hủy lần giao đang chạy' : 'Hủy phiếu giao'}</h3>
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
            {isProcessing ? 'Đang xử lý...' : cancelTarget === 'receive' ? 'Đã nhận đủ hàng thực tế về kho' : 'Xác nhận hủy'}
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
                  {withDriver
                    ? 'Hàng hỏng cần đổi hoặc hủy: đóng hộp này, nhận hàng về kho, rồi bấm "Xuất hủy hàng hỏng".'
                    : 'Hàng hỏng cần đổi hoặc hủy: đóng hộp này và bấm "Xuất hủy hàng hỏng" (tự lập phiếu điều chỉnh kho).'}
                </p>
              )}
              {resolvingIncident?.incidentType === 'DAMAGED' && (
                <p className="mt-2 text-xs text-slate-500">Chỉ chọn "Không cần xử lý" hoặc "Khác" khi đã kiểm tra và hàng vẫn dùng được: phiếu sẽ được giao tiếp.</p>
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
