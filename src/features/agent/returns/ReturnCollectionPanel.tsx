import { useEffect, useState } from 'react'
import Select from '@/components/ui/Select'
import { DateTimeInput } from '@/components/ui/DateInput'
import ConfirmModal from '@/components/ui/ConfirmModal'
import PermissionAction from '@/components/auth/PermissionAction'
import { usePermission } from '@/context/PermissionContext'
import { describeError } from '@/api/client'
import { returnsApi, type PickupAddressInput, type ReturnPickupAttempt, type ReturnPickupStaff, type SalesReturn } from '@/api/returnsApi'
import { formatDateTime } from '@/utils/units'
import { todayIsoVn } from '@/utils/date'
import { PICKUP_STATUS_BADGE_CLASS, PICKUP_STATUS_LABEL } from './returnLabels'
import { returnCollectionActions, type CollectionActions } from './collectionActions'

const input =
  'h-9 px-2 rounded-md border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 disabled:bg-slate-50'

type Dialog = null | 'cancel-pickup' | 'drop-off' | 'to-pickup'

/** The ASSIGNED or PICKED_UP attempt, if any (the API keeps at most one open). */
export function openPickupOf(ret: SalesReturn): ReturnPickupAttempt | undefined {
  return ret.collection?.pickups?.find((p) => p.status === 'ASSIGNED' || p.status === 'PICKED_UP')
}

/** The API wants an ISO instant; the input gives local "YYYY-MM-DDTHH:mm". */
function toIso(local: string): string | null {
  if (!local) return null
  const at = new Date(local)
  return Number.isNaN(at.getTime()) ? null : at.toISOString()
}

/**
 * An appointment is for later (FLOW_4 §6: the API refuses a past one), so a kept appointment that has gone by must be
 * moved or cleared before the assignment is saved again. '' when the local "YYYY-MM-DDTHH:mm" value is empty or later.
 */
function appointmentError(local: string): string {
  if (!local) return ''
  const at = new Date(local).getTime()
  if (Number.isNaN(at)) return 'Ngày giờ hẹn không hợp lệ'
  return at <= Date.now() ? 'Giờ hẹn phải sau thời điểm hiện tại' : ''
}

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * How the goods of a return reach the store (FLOW_4 §6): the Farmer brings them, or the store sends a staff member.
 * Each staff member sent is one attempt; failed and cancelled attempts stay listed. An exchange at home passes its own
 * `actions` (EXCHANGES.md): the same attempts, on the exchange's return.
 */
export default function ReturnCollectionPanel<T = SalesReturn>({ ret, busy, run, actions }: {
  ret: SalesReturn
  busy: boolean
  run: (action: () => Promise<T>, success: string, failure: string) => Promise<boolean>
  actions?: CollectionActions<T>
}) {
  const act = (actions ?? returnCollectionActions(ret)) as unknown as CollectionActions<T>
  const { has } = usePermission()
  const status = ret.status
  const method = ret.collection?.method ?? 'STORE_DROP_OFF'
  const pickups = ret.collection?.pickups ?? []
  const open = openPickupOf(ret)
  const held = open?.status === 'PICKED_UP' && status === 'APPROVED'
  const changeable = (status === 'REQUESTED' || status === 'APPROVED') && !held
  const canAssign = has(act.assignCode) && status === 'APPROVED' && method === 'STAFF_PICKUP' && !held

  const [staff, setStaff] = useState<ReturnPickupStaff[]>([])
  const [member, setMember] = useState('')
  const [scheduledAt, setScheduledAt] = useState('')
  const [note, setNote] = useState('')
  const [staffError, setStaffError] = useState('')
  const [staffLoading, setStaffLoading] = useState(false)
  const [staffRevision, setStaffRevision] = useState(0)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [reason, setReason] = useState('')
  const [address, setAddress] = useState<PickupAddressInput>({ recipientName: '', recipientPhone: '', addressLine: '', province: '', ward: '', district: '' })

  // The form starts from the open attempt, so the same staff member can move the appointment.
  useEffect(() => {
    setMember(open?.status === 'ASSIGNED' ? open.assignedTo.storeMemberId : '')
    setScheduledAt(open?.status === 'ASSIGNED' ? toLocalInput(open.scheduledAt) : '')
    setNote(open?.status === 'ASSIGNED' ? open.note ?? '' : '')
  }, [open?.id, open?.status, open?.assignedTo.storeMemberId, open?.scheduledAt, open?.note])

  useEffect(() => {
    if (!canAssign) return
    let active = true
    setStaffLoading(true); setStaffError('')
    returnsApi.pickupStaff().then((rows) => { if (active) setStaff(rows) })
      .catch((err) => { if (active) setStaffError(describeError(err, 'Không tải được nhân viên lấy hàng')) })
      .finally(() => { if (active) setStaffLoading(false) })
    return () => { active = false }
  }, [canAssign, ret.id, staffRevision])

  const close = () => { setDialog(null); setReason('') }
  const sameMember = open?.status === 'ASSIGNED' && member === open.assignedTo.storeMemberId
  const addressReady = [address.recipientName, address.recipientPhone, address.addressLine, address.province].every((v) => v.trim())
  const a = ret.collection?.address
  const scheduleError = appointmentError(scheduledAt)

  return (
    <section className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-lowest p-4" aria-label={act.text.region}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{act.text.title}: {act.text.methodLabel[method]}</h3>
        {changeable && (
          <PermissionAction codes={[act.changeCode]}>
            {method === 'STAFF_PICKUP'
              ? <button type="button" disabled={busy} onClick={() => setDialog('drop-off')} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">{act.text.dropOff}</button>
              : <button type="button" disabled={busy} onClick={() => { setAddress({ recipientName: ret.customerName, recipientPhone: '', addressLine: '', province: '', ward: '', district: '' }); setDialog('to-pickup') }} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">{act.text.toPickup}</button>}
          </PermissionAction>
        )}
      </div>

      {method === 'STAFF_PICKUP' && a && (
        <div className="text-sm">
          <p className="font-medium">Địa chỉ lấy hàng</p>
          <p>{a.recipientName} · {a.recipientPhone}</p>
          <p>{[a.addressLine, a.ward, a.district, a.province].filter(Boolean).join(', ')}</p>
        </div>
      )}
      {method === 'STORE_DROP_OFF' && pickups.length === 0 && (
        <p className="text-sm text-slate-500">Khách mang hàng đến cửa hàng; xác nhận nhận hàng khi hàng đã về.</p>
      )}

      {method === 'STAFF_PICKUP' && status === 'APPROVED' && (
        open?.status === 'PICKED_UP'
          ? <p className="text-sm text-emerald-800">Nhân viên {open.assignedTo.fullName} đã lấy hàng lúc {formatDateTime(open.pickedUpAt)}. Khi hàng về cửa hàng, bấm “{act.text.receiveButton}”.</p>
          : !open && <p className="text-sm text-slate-500">Chưa phân công nhân viên đến lấy. Chỉ xác nhận nhận hàng sau khi nhân viên đã lấy hàng.</p>
      )}

      {canAssign && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm"><span className="block">Nhân viên lấy hàng</span>
            <Select aria-label="Nhân viên lấy hàng" className={`${input} min-w-[220px]`} value={member} disabled={busy || staffLoading} onChange={(e) => setMember(e.target.value)}>
              <option value="">{staffLoading ? 'Đang tải…' : 'Chọn nhân viên'}</option>
              {staff.map((m) => <option key={m.storeMemberId} value={m.storeMemberId}>{m.fullName}{m.phoneNumber ? ` · ${m.phoneNumber}` : ''}</option>)}
            </Select>
          </label>
          <label className="space-y-1 text-sm"><span className="block">Giờ hẹn (tùy chọn)</span>
            <DateTimeInput aria-label="Giờ hẹn lấy hàng" className={`${input} w-[260px]`} value={scheduledAt} min={todayIsoVn()} disabled={busy} onChange={(e) => setScheduledAt(e.target.value)} />
            {scheduleError && <span role="alert" data-testid="pickup-schedule-error" className="block text-xs font-medium text-rose-700">{scheduleError}</span>}
          </label>
          <label className="space-y-1 text-sm"><span className="block">Ghi chú cho nhân viên</span>
            <input aria-label="Ghi chú cho nhân viên" className={`${input} min-w-[220px]`} maxLength={1000} value={note} disabled={busy} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="button" className="h-9 rounded-lg bg-emerald-700 px-4 text-sm font-medium text-white disabled:opacity-50" disabled={busy || staffLoading || !member || !!scheduleError}
            onClick={() => void run(() => act.assignPickup(member, { scheduledAt: toIso(scheduledAt), note: note.trim() || null }),
              sameMember ? 'Đã cập nhật lịch hẹn lấy hàng' : 'Đã phân công nhân viên lấy hàng', 'Không phân công được nhân viên')}>
            {sameMember ? 'Cập nhật lịch hẹn' : open ? 'Đổi nhân viên lấy hàng' : 'Phân công lấy hàng'}
          </button>
          {open?.status === 'ASSIGNED' && (
            <button type="button" disabled={busy} onClick={() => setDialog('cancel-pickup')} className="h-9 rounded-lg border border-rose-200 bg-white px-3 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50">Hủy lượt lấy hàng</button>
          )}
          {staffError && <p role="alert" className="text-sm text-rose-700">{staffError} <button type="button" className="underline" onClick={() => setStaffRevision((v) => v + 1)}>Tải lại</button></p>}
          {!staffLoading && !staffError && !staff.length && <p className="text-sm text-slate-500">Không có nhân viên giao hàng đang hoạt động.</p>}
        </div>
      )}

      {pickups.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">Các lượt đi lấy hàng</p>
          <ol className="space-y-2" aria-label="Các lượt đi lấy hàng">
            {pickups.map((p) => (
              <li key={p.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded px-2 py-0.5 text-[11px] font-bold ${PICKUP_STATUS_BADGE_CLASS[p.status]}`}>{PICKUP_STATUS_LABEL[p.status]}</span>
                  <strong>{p.assignedTo.fullName}</strong>
                  {p.assignedTo.phoneNumber && <a className="underline" href={`tel:${p.assignedTo.phoneNumber}`}>{p.assignedTo.phoneNumber}</a>}
                  <span className="text-slate-500">· phân công {formatDateTime(p.createdAt)}</span>
                </div>
                {p.scheduledAt && <p>Giờ hẹn: {formatDateTime(p.scheduledAt)}</p>}
                {p.note && <p className="text-slate-600">Ghi chú: {p.note}</p>}
                {p.status === 'PICKED_UP' && <p>Đã lấy hàng lúc {formatDateTime(p.pickedUpAt)}{p.proofImageUrl && <> · <a className="text-emerald-700 underline" href={p.proofImageUrl} target="_blank" rel="noreferrer">Xem ảnh</a></>}</p>}
                {p.status === 'FAILED' && <p className="text-rose-700">Không lấy được lúc {formatDateTime(p.failedAt)}: {p.failureReason}</p>}
                {p.status === 'CANCELLED' && <p className="text-slate-600">Đã hủy lúc {formatDateTime(p.cancelledAt)}: {p.cancelReason}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}

      <ConfirmModal
        open={dialog === 'cancel-pickup'}
        title="Hủy lượt lấy hàng"
        message="Nhân viên sẽ được báo không cần đến lấy hàng nữa. Bạn có thể phân công lại sau."
        confirmLabel="Hủy lượt lấy"
        tone="danger"
        busy={busy}
        confirmDisabled={reason.trim() === ''}
        onConfirm={() => void run(() => act.cancelPickup(reason.trim()), 'Đã hủy lượt lấy hàng', 'Không hủy được lượt lấy hàng').then((ok) => { if (ok) close() })}
        onClose={close}
      >
        <label className="block space-y-1 text-sm" htmlFor="rt-cancel-pickup"><span className="font-medium text-slate-700">Lý do (bắt buộc)</span>
          <textarea id="rt-cancel-pickup" className="w-full min-h-[64px] rounded-lg border border-slate-200 px-3 py-2 text-sm" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </ConfirmModal>
      <ConfirmModal
        open={dialog === 'drop-off'}
        title={act.text.dropOff}
        message={open ? `Lượt lấy hàng của ${open.assignedTo.fullName} sẽ bị hủy và nhân viên được báo. Địa chỉ lấy hàng được bỏ.` : 'Địa chỉ lấy hàng được bỏ; xác nhận nhận hàng khi khách mang hàng đến.'}
        confirmLabel={act.text.dropOffConfirm}
        busy={busy}
        onConfirm={() => void run(() => act.toDropOff(), act.text.dropOffDone, 'Không đổi được cách nhận hàng').then((ok) => { if (ok) close() })}
        onClose={close}
      />
      <ConfirmModal
        open={dialog === 'to-pickup'}
        title={act.text.toPickupTitle}
        message="Nhập nơi lấy hàng. Sau khi yêu cầu được duyệt, phân công nhân viên đến lấy."
        confirmLabel="Lưu địa chỉ lấy hàng"
        busy={busy}
        confirmDisabled={!addressReady}
        onConfirm={() => void run(() => act.toPickup({ ...address, recipientName: address.recipientName.trim(), recipientPhone: address.recipientPhone.trim(), addressLine: address.addressLine.trim(), province: address.province.trim(), ward: address.ward?.trim() || null, district: address.district?.trim() || null }),
          act.text.toPickupDone, 'Không đổi được cách nhận hàng').then((ok) => { if (ok) close() })}
        onClose={close}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {([
            ['recipientName', 'Người giao hàng trả *', 150],
            ['recipientPhone', 'Số điện thoại *', 20],
            ['addressLine', 'Số nhà, đường, ấp *', 500],
            ['province', 'Tỉnh/thành phố *', 150],
            ['district', 'Quận/huyện', 150],
            ['ward', 'Phường/xã', 150],
          ] as const).map(([key, label, max]) => (
            <label key={key} className="block space-y-1 text-sm"><span>{label}</span>
              <input aria-label={label.replace(' *', '')} className={`${input} w-full`} maxLength={max} value={address[key] ?? ''} onChange={(e) => setAddress((prev) => ({ ...prev, [key]: e.target.value }))} />
            </label>
          ))}
        </div>
      </ConfirmModal>
    </section>
  )
}
