import { useDialogLayer } from './useDialogLayer'
import { type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import './modal.css'

interface ModalFrameProps {
  open: boolean
  onClose: () => void
  title?: string
  busy?: boolean
  children: ReactNode
  widthClassName?: string
  panelClassName?: string
  initialFocus?: 'panel' | 'field'
}

export default function ModalFrame({ open, onClose, title, busy = false, children, widthClassName, panelClassName, initialFocus = 'field' }: ModalFrameProps) {
  const panelRef = useDialogLayer(open, onClose, busy, initialFocus)

  if (!open) return null
  const width = widthClassName?.includes('max-w-4xl') ? 1024 : widthClassName?.includes('max-w-3xl') ? 896 : 760
  return createPortal(
    <div className="modal-overlay" onClick={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={title ?? 'Thông tin và thao tác'} tabIndex={-1} className={`modal-panel ${panelClassName ?? ''}`} style={{ '--modal-width': `${width}px` } as CSSProperties}>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Đóng" className="modal-close"><X size={22} /></button>
        {children}
      </div>
    </div>,
    document.body,
  )
}
