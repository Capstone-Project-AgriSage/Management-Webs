import { quantityDisplay, type QuantityOptions } from '@/utils/quantityDisplay'

/** Distinguishes counted stock, historical equivalents and intact purchase units. */
export default function QuantityDisplay({ className = '', ...props }: QuantityOptions & { className?: string }) {
  const display = quantityDisplay(props)
  return <span className={`inline-block tabular-nums ${className}`}>
    <span className="block whitespace-nowrap">{display.primary}</span>
    {display.secondary && <span className="mt-0.5 block text-xs font-normal text-on-surface-variant">{display.secondary}</span>}
  </span>
}
