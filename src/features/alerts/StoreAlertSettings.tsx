import { Play, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { ALERT_SOUNDS, playAlertSound, unlockAlertAudio, type AlertSound } from './alertAudio'
import { setAlertSound, setSoundBlocked, useAlertState } from './alertStore'

const ROWS: { sound: AlertSound; label: string }[] = [
  { sound: 'newOrder', label: 'Khi có đơn hàng mới' },
  { sound: 'pending', label: 'Nhắc lại mỗi 2 phút khi còn đơn trực tuyến chờ xác nhận' },
  { sound: 'paid', label: 'Khi khách thanh toán online (payOS)' },
  { sound: 'cancelled', label: 'Khi khách tự huỷ đơn' },
  { sound: 'returnRequested', label: 'Khi có yêu cầu trả hàng' },
]

// Topbar control of the store alerts (StoreAlerts): one switch and a test button per sound, plus
// the browser settings that keep a background tab able to ring.
export default function StoreAlertSettings() {
  const { currentRole } = useAuth()
  const { has } = usePermission()
  const { settings, soundBlocked } = useAlertState()
  const [open, setOpen] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent | FocusEvent) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        trigger.current?.focus()
      } else if (panel.current?.contains(event.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  if (!(currentRole === 'agent' || currentRole === 'sales_staff') || !has('ORDERS.READ')) return null

  const anySound = Object.values(settings.sounds).some(Boolean)
  const test = async (sound: AlertSound) => {
    await unlockAlertAudio()
    setSoundBlocked((await playAlertSound(sound)) === 'blocked')
  }
  const state = !anySound ? 'đang tắt' : soundBlocked ? 'đang bị trình duyệt chặn' : 'đang bật'

  return (
    <div className="relative" ref={panel}>
      <button
        ref={trigger}
        type="button"
        className="topbar-icon flex items-center justify-center rounded-lg hover:bg-surface-container-low text-on-surface-variant relative transition-colors"
        title="Âm thanh thông báo của cửa hàng"
        aria-label={`Âm thanh thông báo: ${state}`}
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        {anySound && !soundBlocked ? <Volume2 size={18} aria-hidden="true" /> : <VolumeX size={18} aria-hidden="true" />}
        {anySound && soundBlocked ? <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" /> : null}
      </button>
      {open && (
        <div role="dialog" aria-label="Cài đặt âm thanh thông báo" className="fixed right-4 top-16 sm:absolute sm:right-0 sm:top-11 z-50 w-[min(360px,calc(100vw-2rem))] max-h-[calc(100dvh-5rem)] overflow-y-auto overscroll-contain space-y-3 rounded-xl border border-outline-variant bg-white p-4 text-sm shadow-xl">
          <p className="font-semibold text-on-surface">Âm thanh thông báo</p>
          <ul className="space-y-2">
            {ROWS.map(row => (
              <li key={row.sound} className="flex items-start gap-2">
                <label className="flex min-w-0 flex-1 items-start gap-2">
                  <input type="checkbox" className="mt-0.5" checked={settings.sounds[row.sound]} onChange={e => setAlertSound(row.sound, e.target.checked)} />
                  <span>{row.label} <span className="text-on-surface-variant">— “{ALERT_SOUNDS[row.sound].text}”</span></span>
                </label>
                <button type="button" onClick={() => { void test(row.sound) }} aria-label={`Nghe thử: ${ALERT_SOUNDS[row.sound].text}`}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-outline-variant text-on-surface-variant hover:bg-surface-container-low">
                  <Play size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          {anySound && soundBlocked ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant pt-3 text-amber-800">
              <p>Trình duyệt đang chặn âm thanh thông báo.</p>
              <button type="button" onClick={() => { void unlockAlertAudio().then(ok => { if (ok) setSoundBlocked(false) }) }}
                className="rounded-lg border border-amber-300 px-3 py-1 font-medium hover:bg-amber-50">Bật âm thanh</button>
            </div>
          ) : null}
          <p className="text-xs leading-relaxed text-on-surface-variant">
            Để luôn nghe được khi trang mở ở tab nền: cho phép trang này tự phát âm thanh và không cho tab ngủ (Edge: Cài đặt ›
            Hệ thống và hiệu suất › Không bao giờ đặt các trang này vào chế độ ngủ). Tắt hẳn trình duyệt thì không báo được.
          </p>
        </div>
      )}
    </div>
  )
}
