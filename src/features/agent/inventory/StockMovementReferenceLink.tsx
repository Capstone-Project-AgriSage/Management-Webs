import { Link } from 'react-router-dom'
import type { StockMovementReference } from '@/api/stockApi'
import { REFERENCE_TYPE_LABEL } from './stockLabels'

export default function StockMovementReferenceLink({ reference, onMovement }: {
  reference?: StockMovementReference | null
  onMovement?: (id: string) => void
}) {
  if (!reference) return <span className="text-on-surface-variant">—</span>
  const id = encodeURIComponent(reference.id)
  const label = [REFERENCE_TYPE_LABEL[reference.type], reference.number].filter(Boolean).join(' · ')
  const destinations = {
    GOODS_RECEIPT: `/agent/purchases/receipts/${id}`,
    STOCKTAKE: `/agent/inventory/stocktake/${id}`,
    SALES_RETURN: `/agent/returns/${id}`,
    ORDER: `/agent/orders?open=${id}`,
    DELIVERY: `/agent/deliveries?open=${id}`,
    STOCK_MOVEMENT: `/agent/inventory/history?movementId=${id}`,
  }
  const className = 'font-medium text-primary hover:underline'
  return reference.type === 'STOCK_MOVEMENT' && onMovement
    ? <button type="button" className={className} onClick={() => onMovement(reference.id)}>{label}</button>
    : <Link className={className} to={destinations[reference.type]}>{label}</Link>
}
