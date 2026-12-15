import { CircleCheck, CircleAlert, Info, TriangleAlert } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type ToastType = 'success' | 'error' | 'info' | 'warning'

interface Toast {
  id: number
  message: string
  type: ToastType
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined)

const TOAST_ICON: Record<ToastType, { icon: typeof CircleCheck; className: string }> = {
  success: { icon: CircleCheck, className: 'text-primary-fixed-dim' },
  error: { icon: CircleAlert, className: 'text-red-300' },
  info: { icon: Info, className: 'text-sky-300' },
  warning: { icon: TriangleAlert, className: 'text-amber-300' },
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(0)

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    const id = nextId.current++
    setToasts(prev => {
      if (prev.some(t => t.type === type && t.message === message)) return prev
      const next = { id, message, type }
      // Never make a failed write wait behind earlier success notifications.
      if (type === 'error') return [...prev.filter(t => t.type === 'error'), next]
      return [...prev.filter(t => t.type !== 'success'), next]
    })
  }, [])

  const current = toasts[0]
  useEffect(() => {
    if (!current) return
    const timer = setTimeout(() => setToasts(queue => queue.filter(t => t.id !== current.id)),
      current.type === 'error' ? 5000 : 3000)
    return () => clearTimeout(timer)
  }, [current])

  const Icon = current && TOAST_ICON[current.type].icon
  const value = useMemo(() => ({ showToast }), [showToast])
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 left-4 z-[1600] flex flex-col gap-2 items-end pointer-events-none">
        {toasts.slice(0, 1).map((toast) => (
          <div
            key={toast.id}
            role={toast.type === 'error' ? 'alert' : 'status'}
            className={`[overflow-wrap:anywhere] max-w-full sm:max-w-sm flex items-center gap-2 text-white px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium ${
              toast.type === 'error' ? 'bg-red-800' : 'bg-on-surface'
            }`}
          >
            <Icon size={18} aria-hidden="true" className={`shrink-0 ${TOAST_ICON[toast.type].className}`} />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
