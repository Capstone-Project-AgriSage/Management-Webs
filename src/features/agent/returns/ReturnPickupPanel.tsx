import { useEffect, useState } from 'react'
import { ApiError, describeError } from '@/api/client'
import { returnsApi, type AssignPickupRequest, type ReceiveMethod, type ReturnPickup, type SalesReturn } from '@/api/returnsApi'
import { staffApi, type StaffResponse } from '@/api/staffApi'
import PermissionAction from '@/components/auth/PermissionAction'
import ConfirmModal from '@/components/ui/ConfirmModal'
import { useToast } from '@/context/ToastContext'
import { formatDateTime } from '@/utils/units'
import { PICKUP_STATUS_BADGE_CLASS, PICKUP_STATUS_LABEL, RECEIVE_METHOD_LABEL } from './returnLabels'

// "Nhận hàng" of a sales return (FLOW_4 §6a): the customer brings the goods, or the store sends a delivery staff member to
// collect them. The driver confirms with a photo in the delivery app; staff then confirm receipt at the store.

const input =
  'w-full h-10 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500'

type Form = {
  assignedToUserId: string
  scheduledAt: string
  contactName: string
  contactPhone: string
  addressLine: string
  ward: string
  district: string
  province: string
  note: string
}

const pad = (n: number) => String(n).padStart(2, '0')
// <input type="datetime-local"> works in the browser's local time.
const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const address = (p: { addressLine: string; ward: string | null; district: string | null; province: string }) =>
  [p.addressLine, p.ward, p.district, p.province].filter(Boolean).join(', ')

// Older API answers have no pickups: treat them as none.
export const openPickupOf = (ret: SalesReturn): ReturnPickup | undefined =>
  (ret.pickups ?? []).find((p) => p.status === 'ASSIGNED' || p.status === 'PICKED_UP')

export default function ReturnPickupPanel({ ret, onChanged }: { ret: SalesReturn; onChanged: (r: SalesReturn) => void }) {
  const { showToast } = useToast()
  const [drivers, setDrivers] = useState<StaffResponse[]>([])
  const [driversForbidden, setDriversForbidden] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [editing, setEditing] = useState(false)
  const [switchTo, setSwitchTo] = useState<ReceiveMethod | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  const open = openPickupOf(ret)
  const pickups = ret.pickups ?? []
  const history = pickups.filter((p) => p !== open)
  const active = ret.status === 'REQUESTED' || ret.status === 'APPROVED'
  const pickedUp = open?.status === 'PICKED_UP'
  const pickupMethod = ret.receiveMethod === 'STORE_PICKUP'

  useEffect(() => {
    if (!active) return
    staffApi
      .getStaff({ role: 'DELIVERY_STAFF', status: 'ACTIVE', pageSize: 100 })
      .then((data) => setDrivers(data.items || []))
      .catch((err) => {
        setDrivers([])
        setDriversForbidden(err instanceof ApiError && err.status === 403)
      })
  }, [active])

  const startForm = (edit: boolean) => {
    const s = ret.suggestedPickupContact
    setEditing(edit)
    setForm(
      edit && open
        ? {
            assignedToUserId: open.assignedToUserId,
            scheduledAt: toLocalInput(open.scheduledAt),
            contactName: open.contactName,
            contactPhone: open.contactPhone,
            addressLine: open.addressLine,
            ward: open.ward ?? '',
            district: open.district ?? '',
            province: open.province,
            note: open.note ?? '',
          }
        : {
            assignedToUserId: drivers[0]?.id ?? '',
            scheduledAt: '',
            contactName: s?.name ?? ret.customerName,
            contactPhone: s?.phone ?? '',
            addressLine: s?.addressLine ?? '',
            ward: s?.ward ?? '',
            district: s?.district ?? '',
            province: s?.province ?? '',
            note: '',
          },
    )
  }

  const act = async (action: () => Promise<SalesReturn>, success: string, failure: string) => {
    setBusy(true)
    try {
      onChanged(await action())
      showToast(success, 'success')
      return true
    } catch (err) {
      showToast(describeError(err, failure), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    if (!form) return
    const body: AssignPickupRequest = {
      assignedToUserId: form.assignedToUserId,
      contactName: form.contactName.trim(),
      contactPhone: form.contactPhone.trim(),
      addressLine: form.addressLine.trim(),
      ward: form.ward.trim() || null,
      district: form.district.trim() || null,
      province: form.province.trim(),
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
      note: form.note.trim() || null,
    }
    const ok = await act(
      () => (editing ? returnsApi.changePickup(ret.id, body) : returnsApi.assignPickup(ret.id, body)),
      editing ? 'Đã cập nhật việc lấy hàng' : 'Đã giao việc lấy hàng cho tài xế',
      'Không giao được việc lấy hàng',
    )
    if (ok) setForm(null)
  }

  const formValid =
    !!form && !!form.assignedToUserId && !!form.contactName.trim() && !!form.contactPhone.trim() && !!form.addressLine.trim() && !!form.province.trim()

  if (!active && pickups.length === 0) return null

  return (
    <section className="bg-surface-container-lowest rounded-xl border border-outline-variant shadow-sm p-4 space-y-4" aria-label="Nhận hàng">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-on-surface">Nhận hàng</h3>
        {active && !pickedUp ? (
          <PermissionAction codes={['RETURN_PICKUPS.ASSIGN']}>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cách nhận hàng">
              {(['CUSTOMER_DROP_OFF', 'STORE_PICKUP'] as ReceiveMethod[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={ret.receiveMethod === m}
                  disabled={busy}
                  onClick={() => (ret.receiveMethod === m ? undefined : setSwitchTo(m))}
                  className={`h-9 px-3 rounded-lg border text-sm font-medium ${
                    ret.receiveMethod === m ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {RECEIVE_METHOD_LABEL[m]}
                </button>
              ))}
            </div>
          </PermissionAction>
        ) : (
          <span className="text-sm font-medium text-slate-700">{RECEIVE_METHOD_LABEL[ret.receiveMethod]}</span>
        )}
      </div>

      {!pickupMethod && active ? (
        <p className="text-sm text-slate-600">Khách mang hàng đến cửa hàng; khi hàng tới, bấm “Đã nhận hàng trả về”.</p>
      ) : null}
      {pickupMethod && ret.status === 'REQUESTED' ? (
        <p className="text-sm text-slate-600">Duyệt yêu cầu xong thì chọn nhân viên giao hàng đi lấy hàng.</p>
      ) : null}
      {pickupMethod && ret.status === 'APPROVED' && !open ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600">Chưa có nhân viên nào được giao đi lấy hàng.</p>
          <PermissionAction codes={['RETURN_PICKUPS.ASSIGN']}>
            <button
              type="button"
              onClick={() => startForm(false)}
              disabled={busy}
              className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium shadow-sm disabled:opacity-50"
            >
              Giao cho nhân viên giao hàng
            </button>
          </PermissionAction>
        </div>
      ) : null}

      {open ? (
        <div className="rounded-lg border border-slate-200 p-3 space-y-2 text-sm" data-testid="open-pickup">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`text-[11px] font-bold px-2 py-0.5 rounded ${PICKUP_STATUS_BADGE_CLASS[open.status]}`}>{PICKUP_STATUS_LABEL[open.status]}</span>
            <span className="font-medium text-slate-900">{open.assignedToName}</span>
            {open.assignedToPhone ? <span className="text-slate-500">· {open.assignedToPhone}</span> : null}
          </div>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
            <div>
              <dt className="text-slate-500">Hẹn lấy lúc</dt>
              <dd>{open.scheduledAt ? formatDateTime(open.scheduledAt) : 'Chưa hẹn giờ'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Người giao hàng</dt>
              <dd>
                {open.contactName} · {open.contactPhone}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-slate-500">Địa chỉ lấy hàng</dt>
              <dd>{address(open)}</dd>
            </div>
            {open.note ? (
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Ghi chú cho tài xế</dt>
                <dd className="whitespace-pre-line">{open.note}</dd>
              </div>
            ) : null}
            {open.pickedUpAt ? (
              <div className="sm:col-span-2">
                <dt className="text-slate-500">Đã lấy hàng lúc</dt>
                <dd>
                  {formatDateTime(open.pickedUpAt)}
                  {open.proofImageUrl ? (
                    <a href={open.proofImageUrl} target="_blank" rel="noreferrer" className="ml-2 text-emerald-700 font-medium hover:underline">
                      Xem ảnh hàng đã lấy
                    </a>
                  ) : null}
                </dd>
              </div>
            ) : null}
          </dl>
          {open.status === 'ASSIGNED' && ret.status === 'APPROVED' ? (
            <PermissionAction codes={['RETURN_PICKUPS.ASSIGN']}>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" onClick={() => startForm(true)} disabled={busy} className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium">
                  Đổi tài xế / giờ hẹn
                </button>
                <button type="button" onClick={() => setCancelling(true)} disabled={busy} className="h-9 px-3 rounded-lg border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 text-sm font-medium">
                  Hủy lượt lấy hàng
                </button>
              </div>
            </PermissionAction>
          ) : null}
          {pickedUp && ret.status === 'APPROVED' ? (
            <p className="text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-md px-2 py-1">Khi tài xế mang hàng về tới cửa hàng, bấm “Đã nhận hàng trả về”.</p>
          ) : null}
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="space-y-1">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">Các lượt trước</h4>
          <ul className="space-y-1 text-sm">
            {history.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${PICKUP_STATUS_BADGE_CLASS[p.status]}`}>{PICKUP_STATUS_LABEL[p.status]}</span>
                <span className="text-slate-800">{p.assignedToName}</span>
                <span className="text-slate-500">· {formatDateTime(p.failedAt ?? p.cancelledAt ?? p.createdAt)}</span>
                {p.failureReason || p.cancelReason ? <span className="text-slate-600">· {p.failureReason ?? p.cancelReason}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ConfirmModal
        open={form !== null}
        title={editing ? 'Đổi việc lấy hàng' : 'Giao cho nhân viên giao hàng'}
        message="Tài xế thấy việc này trong ứng dụng giao hàng, đến lấy hàng, chụp ảnh hàng đã lấy rồi mang về cửa hàng."
        confirmLabel={editing ? 'Lưu thay đổi' : 'Giao việc'}
        busy={busy}
        confirmDisabled={!formValid}
        onConfirm={submit}
        onClose={() => setForm(null)}
      >
        {form ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <label className="sm:col-span-2 space-y-1">
              <span className="font-medium text-slate-700">Nhân viên giao hàng</span>
              {driversForbidden ? (
                <p className="text-rose-700">Bạn không có quyền xem danh sách nhân viên.</p>
              ) : drivers.length === 0 ? (
                <p className="text-slate-600">Cửa hàng chưa có nhân viên giao hàng đang làm việc.</p>
              ) : (
                <select className={input} value={form.assignedToUserId} onChange={(e) => setForm({ ...form, assignedToUserId: e.target.value })}>
                  {drivers.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.fullName}
                      {d.phoneNumber ? ` · ${d.phoneNumber}` : ''}
                    </option>
                  ))}
                </select>
              )}
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="font-medium text-slate-700">Hẹn lấy lúc (không bắt buộc)</span>
              <input type="datetime-local" className={input} value={form.scheduledAt} onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">Người giao hàng</span>
              <input className={input} maxLength={150} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">Số điện thoại</span>
              <input className={input} maxLength={20} inputMode="tel" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} />
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="font-medium text-slate-700">Địa chỉ (số nhà, ấp, đường)</span>
              <input className={input} maxLength={500} value={form.addressLine} onChange={(e) => setForm({ ...form, addressLine: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">Phường / xã</span>
              <input className={input} maxLength={150} value={form.ward} onChange={(e) => setForm({ ...form, ward: e.target.value })} />
            </label>
            <label className="space-y-1">
              <span className="font-medium text-slate-700">Tỉnh / thành phố</span>
              <input className={input} maxLength={150} value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} />
            </label>
            <label className="sm:col-span-2 space-y-1">
              <span className="font-medium text-slate-700">Ghi chú cho tài xế (không bắt buộc)</span>
              <textarea className={`${input} h-auto min-h-[60px] py-2`} maxLength={1000} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </label>
          </div>
        ) : null}
      </ConfirmModal>

      <ConfirmModal
        open={switchTo !== null}
        title="Đổi cách nhận hàng"
        message={
          switchTo === 'CUSTOMER_DROP_OFF'
            ? open
              ? `Khách sẽ tự mang hàng đến cửa hàng. Việc lấy hàng của ${open.assignedToName} sẽ bị hủy và tài xế được báo.`
              : 'Khách sẽ tự mang hàng đến cửa hàng.'
            : 'Cửa hàng sẽ cử nhân viên giao hàng đến lấy hàng.'
        }
        confirmLabel="Đổi"
        busy={busy}
        onConfirm={async () => {
          if (switchTo && (await act(() => returnsApi.changeReceiveMethod(ret.id, switchTo), 'Đã đổi cách nhận hàng', 'Không đổi được cách nhận hàng')))
            setSwitchTo(null)
        }}
        onClose={() => setSwitchTo(null)}
      />

      <ConfirmModal
        open={cancelling}
        title="Hủy lượt lấy hàng"
        message="Tài xế được báo việc lấy hàng đã hủy. Sau đó có thể giao cho người khác hoặc chuyển sang khách tự mang đến."
        confirmLabel="Hủy lượt lấy"
        tone="danger"
        busy={busy}
        confirmDisabled={reason.trim() === ''}
        onConfirm={async () => {
          if (await act(() => returnsApi.cancelPickup(ret.id, reason.trim()), 'Đã hủy lượt lấy hàng', 'Không hủy được lượt lấy hàng')) {
            setCancelling(false)
            setReason('')
          }
        }}
        onClose={() => {
          setCancelling(false)
          setReason('')
        }}
      >
        <label className="block space-y-1 text-sm">
          <span className="font-medium text-slate-700">Lý do hủy (bắt buộc)</span>
          <textarea className={`${input} h-auto min-h-[60px] py-2`} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
      </ConfirmModal>
    </section>
  )
}
