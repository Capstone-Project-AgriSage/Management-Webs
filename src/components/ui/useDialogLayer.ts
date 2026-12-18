import { useLayoutEffect, useRef } from 'react'
import { lockPageScroll } from './scrollLock'

interface Layer {
  panel: HTMLElement
  opener: HTMLElement | null
}

const layers: Layer[] = []
const selector = 'a[href], button, textarea, input, select, [tabindex], [contenteditable=true]'

export function useDialogLayer(open: boolean, onClose: () => void, busy: boolean, initial: 'panel' | 'field' | 'control') {
  const ref = useRef<HTMLDivElement>(null)
  const latest = useRef({ onClose, busy, initial })
  useLayoutEffect(() => { latest.current = { onClose, busy, initial } })

  useLayoutEffect(() => {
    const panel = ref.current
    if (!open || !panel) return
    const unlock = lockPageScroll()
    const layer: Layer = { panel, opener: document.activeElement instanceof HTMLElement ? document.activeElement : null }
    const previous = layers.at(-1)
    // Keep parent forms mounted so drafts, validation and scroll position survive a confirmation.
    if (previous) previous.panel.parentElement!.inert = true
    layers.push(layer)
    const controls = () => Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(el =>
      el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') &&
      el.getClientRects().length && getComputedStyle(el).visibility === 'visible')
    const items = controls()
    const mode = latest.current.initial
    const field = items.find(el => el.matches('input, textarea, select'))
    const target = mode === 'panel' ? panel : field ?? (mode === 'control' ? items[1] ?? items[0] : panel)
    ;(target ?? panel).focus({ preventScroll: true })

    function handleKey(event: KeyboardEvent) {
      if (layers.at(-1) !== layer || event.defaultPrevented || event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!event.repeat && !latest.current.busy) latest.current.onClose()
        return
      }
      if (event.key !== 'Tab') return
      const items = controls()
      const index = items.findIndex(el => el === document.activeElement)
      if (index < 0 || (event.shiftKey ? index === 0 : index === items.length - 1)) {
        event.preventDefault()
        const next = event.shiftKey ? items.at(-1) : items[0]
        ;(next ?? layer.panel).focus()
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('keydown', handleKey)
      unlock()
      const index = layers.indexOf(layer)
      const child = layers[index + 1]
      layers.splice(index, 1)
      if (child) {
        child.opener = layer.opener
        return
      }
      const parent = layers.at(-1)?.panel
      if (parent?.parentElement) parent.parentElement.inert = false
      const opener = layer.opener
      if (opener?.isConnected && (!parent || parent.contains(opener))) opener.focus({ preventScroll: true })
      if (parent && !parent.contains(document.activeElement)) parent.focus({ preventScroll: true })
    }
  }, [open])
  return ref
}
