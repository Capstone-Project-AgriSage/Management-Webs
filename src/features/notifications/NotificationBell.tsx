import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useNotificationInbox } from '../../hooks/useNotificationInbox'
import { useNotifications } from '../../hooks/useNotifications'
import { notificationIcon, notificationTarget, notificationTime } from './notificationLabels'
import { useAuth } from '../../context/AuthContext'

const dayKey = (date: string) => Number.isNaN(new Date(date).getTime()) ? '' : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(date))
function relativeTime(date: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / 60000))
  return minutes < 1 ? 'Vừa xong' : minutes < 60 ? `${minutes} phút` : minutes < 1440 ? `${Math.floor(minutes / 60)} giờ` : `${Math.floor(minutes / 1440)} ngày`
}

function Inbox({ onClose, panelId }: { onClose: () => void; panelId: string }) {
  const inbox = useNotificationInbox()
  const { currentRole } = useAuth()
  const navigate = useNavigate()
  const today = dayKey(new Date().toISOString())
  const groups = [{ label: 'Hôm nay', items: inbox.items.filter(i => dayKey(i.createdAt) === today) }, { label: 'Trước đó', items: inbox.items.filter(i => dayKey(i.createdAt) !== today) }]
  return <section id={panelId} aria-label="Bảng thông báo" className="flex max-h-[min(680px,calc(100dvh-100px))] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-2xl">
    <div className="space-y-3 px-4 pb-3 pt-4"><div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-bold tracking-tight">Thông báo</h2><button type="button" aria-label="Đóng bảng thông báo" onClick={onClose} className="flex size-9 items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200"><span className="material-symbols-outlined" aria-hidden="true">close</span></button></div><div className="flex gap-2">{([['', 'Tất cả'], ['UNREAD', 'Chưa đọc']] as const).map(([value, label]) => <button type="button" key={value} aria-pressed={inbox.filter === value} disabled={Boolean(inbox.busy)} onClick={() => inbox.changeFilter(value)} className={`rounded-full px-4 py-2 text-sm font-semibold ${inbox.filter === value ? 'bg-blue-100 text-blue-700' : 'hover:bg-slate-100'}`}>{label}</button>)}</div><button type="button" disabled={inbox.disabled || !inbox.unreadCount} onClick={() => void inbox.markAllRead()} className="text-xs font-medium text-blue-700 disabled:opacity-40">Đánh dấu tất cả đã đọc</button></div>
    <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-busy={inbox.loading}>
      {(inbox.loadError || inbox.actionError) && <p role="alert" className="m-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">{inbox.loadError || inbox.actionError}<button type="button" onClick={inbox.reload} className="ml-2 underline">Thử lại</button></p>}
      {inbox.loading ? <p role="status" className="p-8 text-center text-sm text-slate-500">Đang tải thông báo…</p> : !inbox.loadError && !inbox.items.length ? <div className="space-y-2 p-8 text-center"><span className="material-symbols-outlined text-4xl text-slate-300" aria-hidden="true">notifications_none</span><p className="text-sm text-slate-500">{inbox.filter ? 'Bạn đã đọc hết thông báo.' : 'Bạn chưa có thông báo nào.'}</p></div> : groups.map(group => group.items.length > 0 && <div key={group.label}><div className="flex items-center justify-between px-2 pb-1 pt-3"><h3 className="text-sm font-bold">{group.label}</h3><Link to="/notifications" onClick={onClose} className="text-xs text-blue-700 hover:underline">Xem tất cả</Link></div>{group.items.map(item => {
        const unread = item.status === 'UNREAD', target = notificationTarget(item, currentRole)
        return <button type="button" key={item.id} data-notification-id={item.id} disabled={inbox.disabled} onClick={async () => { if (unread) await inbox.markRead(item.id); if (target) { onClose(); navigate(target) } }} className={`my-1 flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-slate-100 disabled:opacity-60 ${unread ? 'bg-blue-50/70' : ''}`}>
          <span className="relative flex size-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-800"><span className="material-symbols-outlined text-2xl" aria-hidden="true">{notificationIcon(item.notificationType)}</span><span className="absolute -bottom-0.5 -right-0.5 flex size-5 items-center justify-center rounded-full border-2 border-white bg-emerald-500 text-[10px] text-white" aria-hidden="true">✓</span></span>
          <span className="min-w-0 flex-1"><span className={`block text-sm leading-5 ${unread ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}`}>{item.title}</span><span className="mt-0.5 line-clamp-2 block text-sm leading-5 text-slate-500">{item.message}</span><time dateTime={item.createdAt} title={notificationTime(item.createdAt)} className={`mt-1 block text-xs ${unread ? 'font-semibold text-blue-600' : 'text-slate-500'}`}>{relativeTime(item.createdAt)}</time></span>{unread && <span className="size-2.5 shrink-0 rounded-full bg-blue-500" aria-label="Thông báo chưa đọc" />}
        </button>
      })}</div>)}
    </div>
    <div className="space-y-2 border-t border-slate-100 p-3">{inbox.page > 1 && <button type="button" className="w-full text-xs text-blue-700 disabled:opacity-50" disabled={inbox.disabled} onClick={() => inbox.setPage(inbox.page - 1)}>Quay lại thông báo mới hơn</button>}{inbox.page < inbox.totalPages && <button type="button" className="w-full rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold hover:bg-slate-200 disabled:opacity-50" disabled={inbox.disabled} onClick={() => inbox.setPage(inbox.page + 1)}>Xem thông báo trước đó</button>}<Link to="/notifications" onClick={onClose} className="block text-center text-sm font-semibold text-blue-700 hover:underline">Xem tất cả thông báo</Link></div>
  </section>
}

export default function NotificationBell() {
  const { unreadCount } = useNotifications()
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState({ top: 70, right: 16 })
  const anchor = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null)
  const panelId = useId(), location = useLocation()
  const [pathname, setPathname] = useState(location.pathname)
  if (pathname !== location.pathname) { setPathname(location.pathname); setOpen(false) }
  useEffect(() => {
    if (!open) return
    const positionPanel = () => { const rect = anchor.current?.getBoundingClientRect(); if (rect) setPosition({ top: rect.bottom + 10, right: Math.max(12, Math.min(window.innerWidth - rect.right, window.innerWidth - 400)) }) }
    const click = (event: PointerEvent) => { if (!panel.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node)) setOpen(false) }
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); anchor.current?.focus() } }
    positionPanel(); panel.current?.querySelector<HTMLButtonElement>('button')?.focus()
    document.addEventListener('pointerdown', click); document.addEventListener('keydown', key); window.addEventListener('resize', positionPanel)
    return () => { document.removeEventListener('pointerdown', click); document.removeEventListener('keydown', key); window.removeEventListener('resize', positionPanel) }
  }, [open])
  return <><button ref={anchor} type="button" title="Thông báo của tôi" aria-label={unreadCount > 0 ? `Thông báo, ${unreadCount} chưa đọc` : 'Thông báo'} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)} className={`relative flex size-10 items-center justify-center rounded-full transition-colors ${open ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-100'}`}><span className="material-symbols-outlined text-[24px]" aria-hidden="true">notifications</span>{unreadCount > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white ring-2 ring-white">{unreadCount > 99 ? '99+' : unreadCount}</span>}</button>{open && createPortal(<div ref={panel} className="fixed z-[100] w-[min(390px,calc(100vw-24px))]" style={position}><Inbox panelId={panelId} onClose={() => { setOpen(false); anchor.current?.focus() }} /></div>, document.body)}</>
}
