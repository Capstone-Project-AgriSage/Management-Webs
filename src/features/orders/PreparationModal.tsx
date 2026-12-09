import { useState } from 'react'
import type { OrderResponse } from '@/api/types'
import type { DeliveryResponse } from '@/api/deliveriesApi'
import DetailModal from '@/components/ui/DetailModal'
import PreparationPanel from './PreparationPanel'

export default function PreparationModal({ order, delivery = null, onClose, onAssigned, onCancelled }: {
  order: OrderResponse | null; delivery?: DeliveryResponse | null; onClose: () => void; onAssigned: (delivery: DeliveryResponse) => void; onCancelled: () => void
}) {
  const [busy, setBusy] = useState(false)
  return <DetailModal open={!!order} title="Chuẩn bị & giao hàng" widthClassName="max-w-3xl" panelClassName="pos-workflow-modal" busy={busy} onClose={onClose}>
    {order && <PreparationPanel key={order.id} order={order} initialDelivery={delivery} onLater={onClose} onAssigned={onAssigned} onCancelled={onCancelled} onBusyChange={setBusy} />}
  </DetailModal>
}
