import { useEffect, useRef, useState } from 'react'
import { CheckCircle, Truck } from 'lucide-react'
import type { InventoryLot, OrderResponse } from '@/api/types'
import { ordersApi, type FefoSuggestionResponse } from '@/api/ordersApi'
import { deliveriesApi, type DeliveryResponse, type StaffRef } from '@/api/deliveriesApi'
import { paymentsApi, type OrderPaymentsSummary } from '@/api/paymentsApi'
import { useWriteOperation } from '@/api/useWriteOperation'
import { inventoryApi } from '@/api/inventoryApi'
import { usePermission } from '@/context/PermissionContext'
import Select from '@/components/ui/Select'
import ModalLayout from '@/components/ui/ModalLayout'
import RowActionsMenu from '@/components/ui/RowActionsMenu'
import AppointmentInput, { appointmentError } from '@/components/ui/AppointmentInput'
import { formatVnd } from '@/utils/money'
import { describeApiError } from '@/utils/apiError'
import { formatDate } from '@/utils/deliveryLabels'

const localTime = (value?: string | null) => value ? new Date(new Date(value).getTime() - new Date(value).getTimezoneOffset() * 60000).toISOString().slice(0,16) : ''
const toIso = (value: string) => value ? new Date(value).toISOString() : null

// One workspace from preparation to dispatch. A saved note is retained before attempting handover,
// so a failed/lost dispatch response is retried on that note and never creates another delivery.
export default function PreparationPanel({ order, initialDelivery = null, onLater, onAssigned, onCancelled, onBusyChange }: {
  order: OrderResponse; initialDelivery?: DeliveryResponse | null; onLater: () => void
  onAssigned: (delivery: DeliveryResponse) => void; onCancelled: () => void; onBusyChange?: (busy: boolean) => void
}) {
  const { has } = usePermission()
  const [delivery, setDelivery] = useState<DeliveryResponse | null>(initialDelivery)
  const saved = useRef<DeliveryResponse | null>(initialDelivery)
  const [currentOrder, setCurrentOrder] = useState(order)
  const [drivers, setDrivers] = useState<StaffRef[]>([])
  const [driver, setDriver] = useState(initialDelivery?.assignedTo?.userId ?? '')
  const [scheduledAt, setScheduledAt] = useState(localTime(initialDelivery?.scheduledAt))
  const [note, setNote] = useState(initialDelivery?.note ?? '')
  const [payment, setPayment] = useState<OrderPaymentsSummary | null>(null)
  const [fefo, setFefo] = useState<FefoSuggestionResponse | null>(null)
  const [planned, setPlanned] = useState<Record<string,number>>({})
  const [travelling, setTravelling] = useState<Record<string,number>>({})
  const [quantities, setQuantities] = useState<Record<string,number>>({})
  const [lotChoices, setLotChoices] = useState<Record<string,InventoryLot[]>>({})
  const [selectedLot, setSelectedLot] = useState<Record<string,string>>({})
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [handedOver, setHandedOver] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [cancelReason, setCancelReason] = useState<string | null>(null)
  const locked = useRef(false)
  const operation = useWriteOperation()
  useEffect(() => {onBusyChange?.(busy);return ()=>onBusyChange?.(false)}, [busy,onBusyChange])
  useEffect(() => {
    let alive=true
    Promise.all([has('DELIVERIES.ASSIGN') ? deliveriesApi.getDrivers() : Promise.resolve([]), paymentsApi.getOrderPayments(order.id), ordersApi.getFefoSuggestions(order.id).catch(e=>{if(!initialDelivery)throw e;return null}), ordersApi.getById(order.id),
      deliveriesApi.getOrderDeliveries(order.id).then(list=>Promise.all(list.filter(d=>d.id!==initialDelivery?.id && !['CANCELLED','DELIVERED'].includes(d.status)).map(d=>deliveriesApi.getDeliveryDetail(d.id))))])
      .then(([staff,money,lots,full,notes])=>{
        if(!alive)return
        const held:Record<string,number>={}
        notes.forEach(d=>d.items.forEach(i=>{held[i.orderItemId]=(held[i.orderItemId]??0)+i.remainingBaseQuantity}))
        const onRoad:Record<string,number>={}
        notes.filter(d=>d.issueStockMovementId||d.dispatchedAt).forEach(d=>d.items.forEach(i=>{onRoad[i.orderItemId]=(onRoad[i.orderItemId]??0)+i.remainingBaseQuantity}))
        setDrivers(staff);setPayment(money);setFefo(lots);setPlanned(held);setTravelling(onRoad);setCurrentOrder(full)
        setQuantities(Object.fromEntries(full.items.map(i=>[i.id, initialDelivery?.items.find(d=>d.orderItemId===i.id)?.plannedQuantity ?? Math.max(0,Math.floor((i.remainingBaseQuantity-(held[i.id]??0))/i.conversionToBase))])))
        setReady(true)
      }).catch(e=>alive&&setError(describeApiError(e)))
    return ()=>{alive=false}
    // The parent may refresh after a write. The mounted workspace owns its saved note and unsaved edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[order.id])
  const inTransit=!!delivery?.issueStockMovementId || !!delivery?.dispatchedAt
  const closed=!!delivery && ['DELIVERED','CANCELLED'].includes(delivery.status)
  const editable=!inTransit&&!closed
  const phase=currentOrder.status==='COMPLETED'?3:inTransit?2:delivery?.assignedTo?1:0
  const deliveryId=delivery?.id
  const stateLabel=delivery?.status==='CANCELLED'?'Đã hủy':delivery?.status==='DELIVERED'&&phase!==3?'Đã giao · đơn chưa hoàn tất':delivery?.status==='RETRY_PENDING'?'Chờ giao lại':delivery?.status==='PARTIALLY_DELIVERED'?'Giao một phần':['Đang chuẩn bị','Chờ xuất phát','Đang giao','Hoàn tất'][phase]
  const scheduleError=delivery&&scheduledAt===localTime(delivery.scheduledAt)?'':appointmentError(scheduledAt)
  const lines=currentOrder.items.filter(i=>!delivery || delivery.items.some(d=>d.orderItemId===i.id))
  const value=lines.reduce((sum,i)=>sum+(quantities[i.id]??0)*i.unitPrice,0)
  const heldValue=currentOrder.items.reduce((sum,i)=>sum+(planned[i.id]??0)*i.unitPrice/i.conversionToBase,0)
  const cod=delivery?.payment?.amountToCollect ?? (currentOrder.settlementType==='COD'?Math.max(0,value-Math.max(0,(payment?.availablePrepayment??0)-heldValue)):0)
  const canSave=has('DELIVERIES.ASSIGN') && (!!delivery || has('DELIVERIES.CREATE'))
  const valid=ready&&!!driver&&!scheduleError&&Object.values(quantities).some(q=>q>0)
  const canHandOver=has('DELIVERIES.DISPATCH') && (!!delivery || canSave)
  useEffect(()=>{
    if(!deliveryId || !inTransit || closed)return
    let alive=true
    const timer=setInterval(()=>{
      Promise.all([deliveriesApi.getDeliveryDetail(deliveryId),ordersApi.getById(order.id),paymentsApi.getOrderPayments(order.id)])
        .then(([d,o,p])=>{if(alive){if(d.status!==saved.current?.status)setNotice('');saved.current=d;setDelivery(d);setCurrentOrder(o);setPayment(p)}}).catch(()=>{})
    },10_000)
    return ()=>{alive=false;clearInterval(timer)}
  },[deliveryId,inTransit,closed,order.id])
  function remember(d:DeliveryResponse){saved.current=d;setDelivery(d);onAssigned(d)}
  async function loadLots(itemId:string,productId:string){
    try{const data=await inventoryApi.getLots({storeProductId:productId,hasStock:true,pageSize:100});setLotChoices(prev=>({...prev,[itemId]:data.items.filter(l=>!l.isExpired&&l.status==='ACTIVE')}))}
    catch(e){setError(describeApiError(e))}
  }
  async function persist():Promise<DeliveryResponse>{
    const existing=saved.current
    if(!existing){
      const d=await deliveriesApi.create(operation.keyed({orderId:order.id,items:Object.entries(quantities).filter(([,q])=>q>0).map(([orderItemId,plannedQuantity])=>({orderItemId,plannedQuantity,
        ...(selectedLot[orderItemId]?{lots:[{inventoryLotId:selectedLot[orderItemId],baseQuantity:plannedQuantity*currentOrder.items.find(i=>i.id===orderItemId)!.conversionToBase}]}:{})})),
        assignedToUserId:driver,scheduledAt:toIso(scheduledAt),note:note.trim()||null}))
      remember(d)
      return d
    }
    let d:DeliveryResponse=existing
    if(driver!==d.assignedTo?.userId){d=await deliveriesApi.assignDriver(d.id,{assignedToUserId:driver});remember(d)}
    if(toIso(scheduledAt)!==(d.scheduledAt?new Date(d.scheduledAt).toISOString():null) || (note.trim()||null)!==(d.note||null)){
      d=await deliveriesApi.updateSchedule(d.id,{scheduledAt:toIso(scheduledAt),note:note.trim()||null});remember(d)
    }
    for(const [orderItemId,lotId] of Object.entries(selectedLot)){
      const item=d.items.find(i=>i.orderItemId===orderItemId)
      if(!item || !lotId)continue
      const active=item.allocations.filter(a=>!['RELEASED','CANCELLED'].includes(a.status))
      if(active.length===1&&active[0].inventoryLotId===lotId)continue
      d=await deliveriesApi.updateDeliveryLots(d.id,item.id,[{inventoryLotId:lotId,baseQuantity:item.plannedBaseQuantity}]);remember(d)
    }
    return d
  }
  async function submit(dispatch:boolean){
    if(locked.current||!valid||!editable||dispatch&&!handedOver)return
    locked.current=true;setBusy(true);setError('');setNotice('')
    try{
      let d=await persist()
      if(dispatch){d=await deliveriesApi.dispatchDelivery(d.id);remember(d);setNotice('Đã xuất kho & bàn giao. Tài xế đang giao hàng.')}
      else setNotice('Đã lưu phân công. Hàng vẫn đang giữ trong kho, chưa xuất kho.')
    }catch(e){setError(`${saved.current?'Đã giữ phiếu '+saved.current.deliveryNumber+'. ':''}${describeApiError(e)}${dispatch&&saved.current?' Có thể thử bàn giao lại trên phiếu này.':''}`)}
    finally{locked.current=false;setBusy(false)}
  }
  async function cancel(){
    if(locked.current||!cancelReason?.trim())return
    locked.current=true;setBusy(true);setError('')
    try{
      if(saved.current){remember(await deliveriesApi.cancelDelivery(saved.current.id,{reason:cancelReason.trim()}));setCancelReason(null)}
      else{await ordersApi.cancel(order.id,{reason:cancelReason.trim()});onCancelled()}
    }catch(e){setError(describeApiError(e))}finally{locked.current=false;setBusy(false)}
  }
  if(cancelReason!==null)return <ModalLayout header={<h2>{delivery?'Hủy phiếu giao':'Hủy đơn hàng'}</h2>} footer={<div><button type="button" disabled={busy} onClick={()=>setCancelReason(null)}>Quay lại</button><button type="button" disabled={busy||!cancelReason.trim()} onClick={cancel} className="rounded-lg bg-rose-600 text-white px-4 py-2 font-bold">Xác nhận hủy</button></div>}>
    <p className="text-sm">{delivery?'Hủy phần chưa xuất kho của phiếu; hàng vẫn thuộc đơn để lập phiếu khác.':'Giải phóng phần giữ hàng và hạn mức chưa sử dụng; khoản đã trả được theo dõi tại đơn hàng.'}</p>
    <textarea aria-label="Lý do hủy đơn" value={cancelReason} onChange={e=>setCancelReason(e.target.value)} maxLength={1000} className="w-full rounded-lg border border-outline-variant p-3" />
    {error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
  </ModalLayout>
  return <ModalLayout header={<div className="space-y-3"><div className="flex justify-between items-center gap-3"><div><h2>Chuẩn bị &amp; giao hàng</h2><p className="text-xs text-on-surface-variant mt-1">{currentOrder.orderNumber}{delivery?` · ${delivery.deliveryNumber}`:''}</p></div>
    <span className="text-xs rounded-full px-2 py-1 bg-primary/10 text-primary">{stateLabel}</span></div>
    <ol className="delivery-workflow-progress" aria-label="Tiến trình chuẩn bị và giao hàng">{['Chuẩn bị','Chờ xuất phát','Đang giao','Hoàn tất'].map((label,i)=><li key={label} className={i<=phase?'is-active':''} aria-current={i===phase&&!closed?'step':undefined}>{i<phase&&<CheckCircle size={12}/>} {label}</li>)}</ol>
  </div>} footer={<div className="pos-dialog-actions">
    <RowActionsMenu triggerLabel="Thao tác chuẩn bị & giao hàng" disabled={busy} actions={editable?[{label:delivery?'Hủy phiếu giao':'Hủy đơn hàng',tone:'danger',permissionCodes:[delivery?'DELIVERIES.CANCEL':'ORDERS.CANCEL'],onClick:()=>setCancelReason('')}]:[]}/>
    <div className="ml-auto flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={onLater} className="px-3 py-2 text-sm">{editable?'Phân công sau':'Đóng'}</button>
      {editable&&canSave&&<button type="button" onClick={()=>submit(false)} disabled={busy||!valid} className="rounded-lg border border-outline-variant px-4 py-2 text-sm font-semibold disabled:opacity-50">{delivery?'Lưu thay đổi':'Lưu phân công'}</button>}
      {editable&&canHandOver&&<button type="button" onClick={()=>submit(true)} disabled={busy||!valid||!handedOver} className="rounded-lg bg-primary text-on-primary px-4 py-2 text-sm font-bold flex gap-2 items-center disabled:opacity-50"><Truck size={16}/>{delivery?'Xuất kho & bàn giao':'Phân công & bàn giao ngay'}</button>}
    </div>
  </div>} bodyClassName="space-y-4">
    <div className="rounded-xl border border-outline-variant p-3 text-sm flex justify-between gap-3"><div><strong>{currentOrder.deliveryAddress?.recipientName||currentOrder.customerName}</strong><p className="mt-1">{currentOrder.deliveryAddress?.recipientPhone||currentOrder.customerPhone}</p><p className="mt-1 text-on-surface-variant">{[currentOrder.deliveryAddress?.addressLine,currentOrder.deliveryAddress?.ward,currentOrder.deliveryAddress?.province].filter(Boolean).join(', ')}</p></div><span className="text-xs text-primary font-semibold">{currentOrder.settlementType==='COD'?'COD':currentOrder.settlementType==='CREDIT'?'Mua chịu':'Trả trước'}</span></div>
    <div className="grid gap-5 md:grid-cols-2"><div className="space-y-4"><h3 className="text-sm font-bold">Hàng hóa giao</h3>
      {lines.map(i=>{
        const line=delivery?.items.find(d=>d.orderItemId===i.id)
        const max=Math.max(0,Math.floor((i.remainingBaseQuantity-(planned[i.id]??0))/i.conversionToBase))
        const lots=line?line.allocations.filter(a=>!['RELEASED','CANCELLED'].includes(a.status)).map(a=>({inventoryLotId:a.inventoryLotId,lotNumber:a.lotNumber,expiryDate:a.expiryDate,quantity:a.allocatedBaseQuantity})): (fefo?.items.find(f=>f.orderItemId===i.id)?.lots??[]).map(a=>({...a,quantity:a.suggestedBaseQuantity}))
        return <section key={i.id} className="rounded-xl border border-outline-variant p-3 text-sm space-y-3"><div className="flex justify-between gap-3"><div className="min-w-0"><strong>{i.productName}</strong><p className="text-xs text-on-surface-variant mt-1">{i.packagingName}</p></div><label className="text-xs text-right shrink-0">Chuyến này<input aria-label={`Số lượng giao ${i.productName}`} type="number" value={quantities[i.id]??0} min={0} max={max} step={1} disabled={!!delivery||busy} onChange={e=>setQuantities(q=>({...q,[i.id]:Math.max(0,Math.min(max,Math.trunc(Number(e.target.value))))}))} className="block w-20 mt-1 rounded-lg border border-outline-variant bg-surface p-2 text-right"/></label></div>
          <div className="flex justify-between text-xs"><span>Đơn giá</span><strong>{formatVnd(i.unitPrice)}</strong></div>
          <div className="grid grid-cols-3 gap-2 border-y border-outline-variant py-3 text-center text-xs"><div><strong>{i.fulfilledBaseQuantity/i.conversionToBase}</strong><p className="mt-1 text-on-surface-variant">Đã giao</p></div><div><strong>{((travelling[i.id]??0)+(inTransit?(line?.remainingBaseQuantity??0):0))/i.conversionToBase}</strong><p className="mt-1 text-on-surface-variant">Đang giao</p></div><div><strong>{quantities[i.id]??0}</strong><p className="mt-1 text-on-surface-variant">Chuyến này</p></div></div>
          <div className="flex justify-between text-xs"><span>Lô xuất kho · FEFO</span>{editable&&has('DELIVERIES.UPDATE')&&<button type="button" disabled={busy} onClick={()=>loadLots(i.id,i.storeProductId)} className="text-primary font-semibold">Đổi lô</button>}</div>
          {lotChoices[i.id]&&editable&&<Select aria-label={`Lô giao ${i.productName}`} value={selectedLot[i.id]??''} onChange={e=>setSelectedLot(s=>({...s,[i.id]:e.target.value}))}><option value="">Giữ phân bổ FEFO</option>{lotChoices[i.id].map(l=><option key={l.id} value={l.id}>{l.lotNumber} · HSD {l.expiryDate}</option>)}</Select>}
          {lots.map(l=><div key={l.inventoryLotId} className="flex justify-between gap-3 text-xs"><div>{l.lotNumber??'Lô hàng'}<p className="mt-1 text-on-surface-variant">HSD: {formatDate(l.expiryDate)}</p></div><span>{l.quantity/i.conversionToBase} {i.packagingName}</span></div>)}
        </section>
      })}
      <section className="rounded-xl border border-outline-variant p-3 text-sm space-y-2"><h3 className="font-bold">Thanh toán</h3><dl className="space-y-2"><div className="flex justify-between gap-3"><dt>Tổng tiền đơn</dt><dd>{formatVnd(currentOrder.totalAmount)}</dd></div><div className="flex justify-between gap-3"><dt>Đã thanh toán</dt><dd>{formatVnd(delivery?.payment?.paidAmount??payment?.paidAmount??0)}</dd></div><div className="flex justify-between gap-3 border-t border-outline-variant pt-3 text-primary font-bold"><dt>Tài xế cần thu chuyến này</dt><dd>{formatVnd(cod)}</dd></div></dl></section>
    </div><div className="space-y-4"><h3 className="text-sm font-bold">Thông tin giao hàng</h3>
      <label className="block text-sm">Tài xế phụ trách<Select aria-label="Tài xế phụ trách" value={driver} disabled={busy||!editable||!has('DELIVERIES.ASSIGN')} onChange={e=>setDriver(e.target.value)} className="w-full mt-2"><option value="">Chọn tài xế</option>{drivers.map(d=><option key={d.userId} value={d.userId}>{d.fullName}{d.phoneNumber?` – ${d.phoneNumber}`:''}</option>)}</Select></label>
      <AppointmentInput label="Ngày giờ giao dự kiến" value={scheduledAt} onChange={setScheduledAt} disabled={busy||!editable||!has('DELIVERIES.ASSIGN')}/>
      {scheduleError&&<p role="alert" className="text-xs text-rose-600">{scheduleError}</p>}
      <label className="block text-sm">Ghi chú cho tài xế<textarea aria-label="Ghi chú cho tài xế" value={note} onChange={e=>setNote(e.target.value)} disabled={busy||!editable||!has('DELIVERIES.ASSIGN')} rows={3} maxLength={1000} placeholder="Ví dụ: Gọi khách trước 15 phút" className="w-full mt-2 rounded-lg border border-outline-variant bg-surface p-3 text-sm"/></label>
    </div></div>
    {editable&&<div className="text-xs text-on-surface-variant space-y-3"><p>Hàng đã được giữ trong kho. Chưa ghi nhận xuất kho.</p><label className="flex items-start gap-2 text-sm text-on-surface"><input aria-label="Đã chuẩn bị và bàn giao hàng thực tế" type="checkbox" checked={handedOver} disabled={busy} onChange={e=>setHandedOver(e.target.checked)}/>Đã chuẩn bị, kiểm tra lô và bàn giao hàng thực tế cho tài xế.</label></div>}
    {notice&&<p role="status" className="rounded-lg bg-primary/5 p-3 text-sm text-primary">{notice}</p>}
    {inTransit&&<p className="text-sm text-primary">{delivery?.status==='DELIVERED'?(phase===3?'Đã giao đủ và hoàn tất đơn hàng.':'Phiếu đã giao xong. Đơn còn hàng hoặc khoản tiền cần xử lý; chưa đánh dấu hoàn tất.'):'Hàng đã xuất kho. Đơn tự hoàn tất khi đủ hàng và đủ điều kiện thanh toán.'}</p>}
    {error&&<p role="alert" className="text-sm text-rose-600">{error}</p>}
  </ModalLayout>
}
