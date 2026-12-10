import { useState } from 'react'
import { MapPin, Pencil, Truck, UserRound } from 'lucide-react'
import type { DeliveryItem, DeliveryResponse, StaffRef } from '@/api/deliveriesApi'
import PermissionAction from '@/components/auth/PermissionAction'
import AppointmentInput from '@/components/ui/AppointmentInput'
import Select from '@/components/ui/Select'
import { formatAddress } from '@/utils/address'
import { formatDate, formatDateTime, openAllocationQuantity } from '@/utils/deliveryLabels'
import { formatVnd } from '@/utils/money'

interface Props {
  delivery: DeliveryResponse; editable: boolean; busy: boolean; drivers: StaffRef[]
  editingDriver: boolean; driverId: string; onDriverChange: (id: string) => void
  schedule: string; onScheduleChange: (value: string) => void; note: string; onNoteChange: (value: string) => void
  scheduleError: string; onSaveSchedule: () => Promise<boolean>; onResetSchedule: () => void
  onChangeLots: (item: DeliveryItem) => void
}

function quantity(item: DeliveryItem, base: number) {
  const conversion = item.plannedBaseQuantity / item.plannedQuantity || 1
  return base % conversion === 0 ? `${base / conversion} ${item.packagingName}` : `${base} đơn vị cơ sở`
}

export default function DeliveryHandoverSummary(p: Props) {
  const { delivery: d } = p
  const [editingSchedule, setEditingSchedule] = useState(false)
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2">
      <section className="rounded-xl border border-outline-variant p-3 space-y-2 text-sm">
        <h3 className="flex items-center gap-2 text-xs font-semibold text-on-surface-variant"><UserRound size={14} /> Người nhận</h3>
        <strong className="block">{d.deliveryAddress?.recipientName || '—'}</strong>
        <p>{d.deliveryAddress?.recipientPhone || '—'}</p>
        <p className="flex items-start gap-1 text-on-surface-variant"><MapPin size={14} className="mt-0.5 shrink-0" />{formatAddress(d.deliveryAddress) || '—'}</p>
        {d.cashRefund && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{d.cashRefund.status === 'PENDING' ? 'Giao kèm tiền mặt hoàn khách' : 'Đã giao tiền hoàn khách'}: {formatVnd(d.cashRefund.amount)} · {d.cashRefund.refundNumber}</p>}
      </section>
      <section className="rounded-xl border border-outline-variant p-3 space-y-2 text-sm">
        <h3 className="flex items-center gap-2 text-xs font-semibold text-on-surface-variant"><Truck size={14} /> Tài xế phụ trách</h3>
        <strong className="block">{d.assignedTo?.fullName || 'Chưa phân công'}</strong>
        {d.assignedTo?.phoneNumber && <p>{d.assignedTo.phoneNumber}</p>}
        {d.assignedTo && <p className="text-xs text-primary">Đã phân công tài xế</p>}
        {p.editable && (p.editingDriver || !d.assignedTo) && <PermissionAction codes={['DELIVERIES.ASSIGN']}>
          <label className="block text-xs font-semibold">Phân công tài xế<Select aria-label="Phân công tài xế" value={p.driverId} onChange={e => p.onDriverChange(e.target.value)} disabled={p.busy} className="mt-1 w-full">
            <option value="">Chọn tài xế</option>{p.drivers.map(driver => <option key={driver.userId} value={driver.userId}>{driver.fullName}{driver.phoneNumber ? ` · ${driver.phoneNumber}` : ''}</option>)}
          </Select></label>
        </PermissionAction>}
      </section>
    </div>
    <section className="rounded-xl border border-outline-variant p-3 text-sm space-y-3">
      <div className="flex items-center justify-between gap-3"><h3 className="font-bold">Lịch giao hàng</h3>
        {p.editable && !editingSchedule && <PermissionAction codes={['DELIVERIES.ASSIGN']}><button type="button" onClick={() => setEditingSchedule(true)} disabled={p.busy} className="flex items-center gap-1 text-xs font-semibold rounded-lg border border-outline-variant px-2 py-1"><Pencil size={12} /> Chỉnh sửa</button></PermissionAction>}
      </div>
      {editingSchedule ? <div className="space-y-3">
        <AppointmentInput label="Ngày giờ giao dự kiến" name="Sửa lịch giao" value={p.schedule} onChange={p.onScheduleChange} disabled={p.busy} />
        <label className="block text-xs font-semibold">Ghi chú tài xế<input aria-label="Ghi chú tài xế" value={p.note} onChange={e => p.onNoteChange(e.target.value)} maxLength={1000} disabled={p.busy} className="mt-1 w-full rounded-lg border border-outline-variant bg-surface p-2 text-sm" /></label>
        {p.scheduleError && <p role="alert" className="text-xs text-rose-600">{p.scheduleError}</p>}
        <div className="flex justify-end gap-2 text-xs"><button type="button" disabled={p.busy} onClick={() => {p.onResetSchedule();setEditingSchedule(false)}} className="px-3 py-2">Hủy chỉnh sửa</button>
          <button type="button" disabled={p.busy || !!p.scheduleError} onClick={async () => {if (await p.onSaveSchedule()) setEditingSchedule(false)}} className="rounded-lg border border-primary px-3 py-2 text-primary font-semibold disabled:opacity-50">Lưu lịch giao</button></div>
      </div> : <dl className="space-y-2 text-xs">
        <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Hẹn giao</dt><dd className="font-semibold text-right">{d.scheduledAt ? formatDateTime(d.scheduledAt) : 'Chưa hẹn'}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-on-surface-variant">Thời gian xuất phát</dt><dd>{d.dispatchedAt ? formatDateTime(d.dispatchedAt) : 'Chưa xuất phát'}</dd></div>
        {d.completedAt && <div className="flex justify-between gap-3"><dt>Hoàn tất</dt><dd>{formatDateTime(d.completedAt)}</dd></div>}
        <div className="flex justify-between gap-3"><dt className="text-on-surface-variant shrink-0">Ghi chú</dt><dd className="text-right whitespace-pre-wrap">{d.note || 'Không có'}</dd></div>
      </dl>}
    </section>
    <section className="space-y-2"><h3 className="text-sm font-bold">Hàng hóa bàn giao</h3>
      {d.items.map(item => <div key={item.id} className="rounded-xl border border-outline-variant p-3 space-y-3 text-sm">
        <div className="flex justify-between items-center gap-3"><div><strong>{item.productName}</strong><p className="text-xs text-on-surface-variant mt-1">{item.packagingName}</p></div><strong className="text-right whitespace-nowrap">{item.plannedQuantity} {item.packagingName}</strong></div>
        {item.deliveredBaseQuantity > 0 && <p className="text-xs text-primary">Đã giao {quantity(item,item.deliveredBaseQuantity)} · Còn {quantity(item,item.remainingBaseQuantity)}</p>}
        <div className="border-t border-outline-variant pt-3 space-y-2">
          <div className="flex justify-between gap-3 text-xs"><span className="font-semibold text-on-surface-variant">Lô xuất kho</span>
            {p.editable && item.remainingBaseQuantity > 0 && <PermissionAction codes={['DELIVERIES.UPDATE']}><button type="button" disabled={p.busy} className="font-semibold text-primary" onClick={() => p.onChangeLots(item)}>Đổi lô</button></PermissionAction>}
          </div>
          {item.allocations.map(a => <div key={a.id} className={`flex justify-between gap-3 text-xs ${['RELEASED','CANCELLED'].includes(a.status) ? 'line-through text-on-surface-variant' : ''}`}>
            <div><span>{a.lotNumber ?? a.inventoryLotId.slice(0,8)}</span><p className="text-on-surface-variant mt-1">HSD: {formatDate(a.expiryDate)}</p></div><span className="text-right">{quantity(item, a.deliveredBaseQuantity + openAllocationQuantity(a))}</span>
          </div>)}
        </div>
      </div>)}
    </section>
    {d.payment && <dl className="grid grid-cols-3 gap-3 border-t border-outline-variant pt-4 text-xs">
      <div className="space-y-2"><dt className="text-on-surface-variant">Tổng tiền đơn</dt><dd className="font-bold">{formatVnd(d.payment.orderTotal)}</dd></div>
      <div className="space-y-2"><dt className="text-on-surface-variant">Đã thanh toán</dt><dd className="font-bold text-primary">{formatVnd(d.payment.paidAmount)}</dd></div>
      <div className="space-y-2"><dt className="text-on-surface-variant">Tài xế cần thu</dt><dd className="font-bold text-primary">{formatVnd(d.payment.amountToCollect)}</dd>{d.payment.settlementType === 'CREDIT' && <p>Mua chịu</p>}</div>
    </dl>}
  </div>
}
