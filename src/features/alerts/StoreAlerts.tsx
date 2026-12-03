import { useEffect, useEffectEvent, useRef } from 'react'
import { notificationsApi, type NotificationItem } from '@/api/notificationsApi'
import { ordersApi } from '@/api/ordersApi'
import { paymentsApi } from '@/api/paymentsApi'
import { useAuth } from '@/context/AuthContext'
import { usePermission } from '@/context/PermissionContext'
import { isAlertAudioUnlocked, playAlertSound, playAlertSounds, unlockAlertAudio, type AlertSound } from './alertAudio'
import { NEW_ORDER_EVENT, getAlertState, lastRingAt, markRing, readRang, setSoundBlocked, writeRang } from './alertStore'

// Spoken alerts for the store team (owner and sale staff) whenever the management web is open, also in a background tab.
// They come from the notifications the server already writes for them, picked up from the realtime signal with a poll
// as a backup:
//   ORDER_PLACED (Farmer checkout)                         → "Có đơn hàng mới"
//   PAYMENT_CONFIRMED / DEBT_PAYMENT_CONFIRMED, payOS only → "Khách đã thanh toán" (staff record cash themselves)
//   order cancelled by the Farmer who placed it            → "Khách đã huỷ đơn" (not when staff cancel)
//   RETURN_REQUESTED                                       → "Có yêu cầu trả hàng"
// and every two minutes while online orders wait for confirmation → "Còn đơn hàng chưa xác nhận".
// One tab of the computer plays the sound. The notification inbox displays the messages.
const POLL_MS = 45_000
const REMIND_MS = 120_000
const FRESH_MS = 12 * 3600_000
const JUST_RANG_MS = 60_000
const LOCK = 'agrisage-store-alerts'
const ONLINE_SOURCES = ['FARMER_WEB', 'FARMER_MOBILE']
const WATCHED = new Set(['ORDER_PLACED', 'PAYMENT_CONFIRMED', 'DEBT_PAYMENT_CONFIRMED', 'ORDER_STATUS_CHANGED', 'RETURN_REQUESTED'])

type NotificationSound = Exclude<AlertSound, 'pending'>

async function withLock(run: () => Promise<void>) {
  if (navigator.locks) await navigator.locks.request(LOCK, run)
  else await run()
}

const text = (value: unknown) => (typeof value === 'string' ? value : '')
async function notificationSound(notification: NotificationItem): Promise<NotificationSound | null> {
  const data = notification.data ?? {}
  const entityId = text(data.entityId)
  const orderId = text(data.orderId) || (data.entityType === 'ORDER' ? entityId : '')
  switch (notification.notificationType) {
    case 'ORDER_PLACED':
      return orderId ? 'newOrder' : null
    case 'PAYMENT_CONFIRMED':
    case 'DEBT_PAYMENT_CONFIRMED': {
      if (data.entityType !== 'PAYMENT' || !entityId) return null
      const payment = await paymentsApi.getPayment(entityId)
      return payment.paymentMethod === 'PAYOS' ? 'paid' : null
    }
    case 'ORDER_STATUS_CHANGED': {
      // The server's cancellation text, then the order itself: cancelled by the Farmer who placed it online.
      if (!orderId || !notification.title.normalize('NFC').toLowerCase().includes('hủy'.normalize('NFC'))) return null
      const order = await ordersApi.getById(orderId)
      if (!order || order.status !== 'CANCELLED' || !ONLINE_SOURCES.includes(order.source)
        || !order.cancelledBy || order.cancelledBy !== order.createdBy) return null
      return 'cancelled'
    }
    case 'RETURN_REQUESTED':
      return data.entityType === 'SALES_RETURN' && entityId ? 'returnRequested' : null
    default:
      return null
  }
}

export default function StoreAlerts() {
  const { currentRole, user } = useAuth()
  const { has } = usePermission()
  const userId = typeof user?.id === 'string' ? user.id : ''
  const enabled = userId !== '' && (currentRole === 'agent' || currentRole === 'sales_staff') && has('ORDERS.READ')
  const shown = useRef(new Set<string>())
  const running = useRef<Promise<void> | null>(null)
  const again = useRef(false)

  const announce = useEffectEvent(async (items: NotificationItem[], ringIds: Set<string>) => {
    const matches = await Promise.all(items.map(async item => ({
      id: item.id,
      sound: await notificationSound(item).catch(() => null),
    })))
    const { sounds: enabledSounds } = getAlertState().settings
    const sounds = new Set<NotificationSound>()
    for (const { id, sound } of matches) {
      if (sound && ringIds.has(id) && enabledSounds[sound]) sounds.add(sound)
    }
    if (sounds.size > 0) void playAlertSounds([...sounds]).then(result => setSoundBlocked(result === 'blocked'))
    if (matches.some(({ sound }) => sound === 'newOrder' || sound === 'cancelled')) window.dispatchEvent(new Event(NEW_ORDER_EVENT))
  })

  const checkOnce = useEffectEvent(async () => {
    if (!enabled) return
    const page = await notificationsApi.list({ status: 'UNREAD', pageSize: 20 })
    const now = Date.now()
    const fresh = page.items.filter(n => WATCHED.has(n.notificationType) && !shown.current.has(n.id)
      && now - Date.parse(n.createdAt) < FRESH_MS)
    if (fresh.length === 0) return
    const ring = new Set<string>()
    let show: NotificationItem[] = []
    await withLock(async () => {
      const rang = readRang(userId)
      for (const n of fresh) if (!rang[n.id]) ring.add(n.id)
      show = fresh.filter(n => ring.has(n.id) || now - rang[n.id] < JUST_RANG_MS)
      if (ring.size === 0) return
      for (const id of ring) rang[id] = now
      writeRang(userId, rang)
      markRing()
    })
    fresh.forEach(n => shown.current.add(n.id))
    if (show.length > 0) await announce(show, ring)
  })

  // One check at a time per tab; a signal during a check runs one more after it.
  const check = useEffectEvent(() => {
    if (running.current) { again.current = true; return }
    running.current = (async () => {
      do {
        again.current = false
        try { await checkOnce() } catch { /* the next signal or poll tries again */ }
      } while (again.current)
      running.current = null
    })()
  })

  const remind = useEffectEvent(async () => {
    if (!enabled || !getAlertState().settings.sounds.pending) return
    try {
      await withLock(async () => {
        if (Date.now() - lastRingAt() < REMIND_MS - 5_000) return
        const pages = await Promise.all(ONLINE_SOURCES.map(source =>
          ordersApi.getOrders({ page: 1, pageSize: 1, status: 'PENDING_CONFIRMATION', source })))
        if (pages.every(page => page.totalCount === 0)) return
        markRing()
        setSoundBlocked((await playAlertSound('pending')) === 'blocked')
      })
    } catch { /* tried again at the next reminder */ }
  })

  useEffect(() => {
    if (!enabled) return
    check()
    const onRealtime = (event: Event) => {
      const topic = (event as CustomEvent<{ topic: string }>).detail?.topic
      if (topic === 'notifications' || topic === 'resync') check()
    }
    window.addEventListener('agrisage-realtime-change', onRealtime)
    const poll = window.setInterval(check, POLL_MS)
    const reminder = window.setInterval(() => { void remind() }, REMIND_MS)
    return () => {
      window.removeEventListener('agrisage-realtime-change', onRealtime)
      window.clearInterval(poll)
      window.clearInterval(reminder)
    }
  }, [enabled])

  // Browsers allow sound after a click or key press on the page: use the first one.
  useEffect(() => {
    if (!enabled) return
    const unlock = () => {
      if (isAlertAudioUnlocked()) return
      void unlockAlertAudio().then(ok => { if (ok) setSoundBlocked(false) })
    }
    window.addEventListener('pointerdown', unlock, true)
    window.addEventListener('keydown', unlock, true)
    return () => {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
  }, [enabled])

  return null
}
