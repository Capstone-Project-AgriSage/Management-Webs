import type { ReactNode } from 'react'
import ModalFrame from './ModalFrame'

interface DetailModalProps {
  open: boolean
  onClose: () => void
  children: ReactNode
  widthClassName?: string
  panelClassName?: string
  initialFocus?: 'panel' | 'field'
  busy?: boolean
  title?: string
}

export default function DetailModal(props: DetailModalProps) {
  return <ModalFrame {...props} />
}
