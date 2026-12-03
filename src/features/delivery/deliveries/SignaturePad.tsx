import { useEffect, useRef, useState } from 'react'

/**
 * The recipient signs with a finger or the mouse (cash refund of an exchange at home, EXCHANGES.md). The signature is
 * exported as a PNG file, uploaded like a delivery proof. `onChange(null)` while empty or after "Ký lại".
 */
export default function SignaturePad({ onChange, disabled }: { onChange: (file: File | null) => void; disabled?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [signed, setSigned] = useState(false)

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    // Draw at the device pixel ratio so the exported PNG is sharp.
    const ratio = window.devicePixelRatio || 1
    c.width = c.offsetWidth * ratio
    c.height = c.offsetHeight * ratio
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(ratio, ratio)
    ctx.lineWidth = 2.5
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#111827'
  }, [])

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const start = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    const { x, y } = point(event)
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 0.1, y + 0.1)
    ctx.stroke()
  }

  const move = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const { x, y } = point(event)
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    setSigned(true)
    canvas.current?.toBlob((blob) => onChange(blob ? new File([blob], 'chu-ky.png', { type: 'image/png' }) : null), 'image/png')
  }

  const clear = () => {
    const c = canvas.current
    const ctx = c?.getContext('2d')
    if (!c || !ctx) return
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.restore()
    setSigned(false)
    onChange(null)
  }

  return (
    <div className="space-y-1">
      <canvas
        ref={canvas}
        aria-label="Khung ký tên người nhận"
        className="h-36 w-full touch-none rounded border border-dashed border-outline-variant bg-white"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerLeave={end}
        onPointerCancel={end}
      />
      <div className="flex items-center justify-between text-xs text-on-surface-variant">
        <span>{signed ? 'Đã ký.' : 'Người nhận ký vào khung trên.'}</span>
        <button type="button" className="underline disabled:opacity-50" disabled={disabled || !signed} onClick={clear}>Ký lại</button>
      </div>
    </div>
  )
}
