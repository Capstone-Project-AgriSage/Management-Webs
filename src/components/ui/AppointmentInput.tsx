import DateInput from './DateInput'
import Select from './Select'
import { todayIsoVn } from '@/utils/date'

/** Appointment slots: every 15 minutes from 07:00 to 19:00 (19:00 is the last one). */
const FIRST_HOUR = 7
const LAST_HOUR = 19
const MINUTES = ['00', '15', '30', '45']
const QUICK_DAYS = [{ days: 0, label: 'Hôm nay' }, { days: 1, label: 'Ngày mai' }] as const
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/

const pad2 = (value: number) => String(value).padStart(2, '0')
const partOfDay = (hour: number) => hour < 12 ? 'sáng' : hour < 18 ? 'chiều' : 'tối'

/** yyyy-MM-dd that is `days` after today on the Vietnam calendar. */
function dayAfterToday(days: number): string {
  const [y, m, d] = todayIsoVn().split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** The "HH:mm" slots of a day that are still ahead of now (all of them for a later day). */
function slotsOf(day: string, now: number): string[] {
  const slots: string[] = []
  for (let hour = FIRST_HOUR; hour <= LAST_HOUR; hour++) {
    for (const minute of MINUTES) {
      if (hour === LAST_HOUR && minute !== '00') break
      const slot = `${pad2(hour)}:${minute}`
      if (new Date(`${day}T${slot}`).getTime() > now) slots.push(slot)
    }
  }
  return slots
}

/**
 * Why an appointment value cannot be sent, or '' when it is empty (no appointment) or a later date and time.
 * A bare yyyy-MM-dd means a day was picked but no time yet.
 */
export function appointmentError(value: string, now = Date.now()): string {
  if (!value) return ''
  if (DAY_ONLY.test(value)) return 'Chọn giờ hẹn'
  const at = new Date(value).getTime()
  if (Number.isNaN(at)) return 'Ngày giờ hẹn không hợp lệ'
  return at <= now ? 'Giờ hẹn phải sau thời điểm hiện tại' : ''
}

type AppointmentInputProps = {
  /** '' (no appointment), yyyy-MM-dd (day picked, time not yet) or yyyy-MM-ddTHH:mm in local time. */
  value: string
  onChange: (value: string) => void
  /** Visible caption. */
  label: string
  /** Accessible name of the day field; the hour and minute lists add " (giờ)" / " (phút)". Defaults to the label. */
  name?: string
  labelClassName?: string
  /** Classes for the day box and the two lists (border, radius, height, colours). */
  inputClassName?: string
  accent?: 'blue' | 'emerald'
  disabled?: boolean
  className?: string
}

/**
 * Optional appointment: "Hôm nay" / "Ngày mai" or the calendar for the day, then an hour list (07–19, with sáng/chiều/tối)
 * and a minute list (00, 15, 30, 45). For today only the times still ahead can be picked.
 */
export default function AppointmentInput({ value, onChange, label, name = label, labelClassName = '', inputClassName = '', accent = 'blue', disabled, className = '' }: AppointmentInputProps) {
  const now = Date.now()
  const day = value.slice(0, 10)
  const time = value.length >= 16 ? value.slice(11, 16) : ''
  const hour = time.slice(0, 2)
  const minute = time.slice(3, 5)
  const slots = day ? slotsOf(day, now) : []
  const today = dayAfterToday(0)
  const todayOpen = slotsOf(today, now).length > 0

  const pickDay = (next: string) => {
    if (!next) { onChange(''); return }
    onChange(time && slotsOf(next, now).includes(time) ? `${next}T${time}` : next)
  }
  const pickHour = (next: string) => {
    if (!next) { onChange(day); return }
    const kept = `${next}:${minute || '00'}`
    onChange(`${day}T${slots.includes(kept) ? kept : slots.find(slot => slot.startsWith(`${next}:`)) ?? kept}`)
  }

  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR + 1 }, (_, i) => pad2(FIRST_HOUR + i))
  if (hour && !hours.includes(hour)) hours.push(hour)
  const minutes = minute && !MINUTES.includes(minute) ? [...MINUTES, minute] : MINUTES
  const activeChip = accent === 'blue' ? 'bg-blue-600 border-blue-600 text-white' : 'bg-emerald-700 border-emerald-700 text-white'
  const idleChip = accent === 'blue' ? 'border-outline-variant text-blue-700 hover:bg-blue-50' : 'border-slate-200 text-emerald-800 hover:bg-emerald-50'
  const list = `${inputClassName} h-9! min-h-9! py-0! pl-2! pr-7! tabular-nums`

  return <div className={`text-sm ${className}`}>
    <div className="mb-1 flex items-center justify-between gap-2">
      <span className={labelClassName}>{label}</span>
      <span className="flex gap-1.5" role="group" aria-label="Chọn nhanh ngày hẹn">
        {QUICK_DAYS.map(({ days, label: text }) => {
          const target = dayAfterToday(days)
          const active = day === target
          return <button
            key={days}
            type="button"
            aria-pressed={active}
            disabled={disabled || (days === 0 && !todayOpen)}
            title={days === 0 && !todayOpen ? 'Đã quá giờ hẹn cuối trong ngày (19:00)' : undefined}
            onClick={() => pickDay(target)}
            className={`px-2.5 py-0.5 rounded-full border text-xs font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${active ? activeChip : idleChip}`}
          >{text}</button>
        })}
      </span>
    </div>
    <div className="flex items-center gap-2">
      <DateInput
        aria-label={name}
        value={day}
        min={todayOpen ? today : dayAfterToday(1)}
        disabled={disabled}
        onChange={event => pickDay(event.target.value)}
        className={`min-w-0 flex-1 ${inputClassName}`}
      />
      <span className="w-[108px] shrink-0">
        <Select aria-label={`${name} (giờ)`} className={list} value={hour} disabled={disabled || !day} onChange={event => pickHour(event.target.value)}>
          <option value="">Giờ</option>
          {hours.map(h => <option key={h} value={h} disabled={h !== hour && !slots.some(slot => slot.startsWith(`${h}:`))}>{h} {partOfDay(Number(h))}</option>)}
        </Select>
      </span>
      <span aria-hidden="true" className="font-semibold text-slate-500">:</span>
      <span className="w-[72px] shrink-0">
        <Select aria-label={`${name} (phút)`} className={list} value={minute} disabled={disabled || !hour} onChange={event => onChange(`${day}T${hour}:${event.target.value}`)}>
          {!minute && <option value="">Phút</option>}
          {minutes.map(m => <option key={m} value={m} disabled={m !== minute && !slots.includes(`${hour}:${m}`)}>{m}</option>)}
        </Select>
      </span>
    </div>
  </div>
}
